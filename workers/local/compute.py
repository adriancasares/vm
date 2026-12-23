"""Run inside the disposable container. No credentials or host mounts."""
import base64
import contextlib
import csv
import io
import json
import math
import sys
import time

import duckdb
import pyarrow as pa


def evaluate(step, tables):
    inputs = {alias: tables[ref] for alias, ref in step["inputs"].items()}
    results = {}

    def output(value, name=None):
        if name not in (step["outputs"] or [None]):
            raise ValueError(f"Undeclared output {name}")
        key = step["id"] if name is None else f'{step["id"]}.{name}'
        if key in results:
            raise ValueError(f"Duplicate output {key}")
        if not isinstance(value, pa.Table):
            value = pa.Table.from_pandas(value, preserve_index=False)
        results[key] = value

    if step["language"] == "sql":
        with duckdb.connect(config={"enable_external_access": False, "threads": 2}) as db:
            for alias, table in inputs.items():
                db.register(alias, table)
            query = db.sql(step["code"])
            if query is None:
                raise ValueError("SQL must return a table")
            output(query.to_arrow_table(), *(step["outputs"] or [None]))
    elif step["language"] == "python":
        exec(compile(step["code"], step["id"], "exec"), {"inputs": inputs, "output": output})
    else:
        raise ValueError("The worker only runs SQL and Python")
    if len(results) != (len(step["outputs"]) or 1):
        raise ValueError("Emit every declared table using output(table, name)")
    return results


def encode(table):
    buffer = io.BytesIO()
    with pa.ipc.new_file(buffer, table.schema) as writer:
        writer.write_table(table)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def decode(source):
    if isinstance(source, str):
        return pa.ipc.open_file(base64.b64decode(source, validate=True)).read_all()
    text = base64.b64decode(source["data"], validate=True).decode("utf-8-sig")
    if source["format"] == "csv":
        # Match the web table reader. Keep all CSV cells as text, including FIPS.
        csv.field_size_limit(10 * 1024**2)
        rows = (row for row in csv.reader(io.StringIO(text, newline=""), strict=True) if row and row != [""])
        names = next(rows, [])
        if not names or len(set(names)) != len(names) or any(not name.strip() for name in names):
            raise ValueError("Invalid CSV header")
        columns = {name: [] for name in names}
        for row in rows:
            for name, value in zip(names, row, strict=True):
                columns[name].append(value)
        table = pa.table(columns)
        if not len(table):
            raise ValueError("Empty CSV")
        return table
    if source["format"] == "json":
        rows = json.loads(text)
        if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict):
            raise ValueError("Expected a JSON array of records")
        fields = rows[0].keys()
        if not fields or any(not name.strip() for name in fields):
            raise ValueError("Invalid JSON columns")
        for row in rows:
            if not isinstance(row, dict) or row.keys() != fields or any(
                isinstance(v, (dict, list)) or (isinstance(v, float) and not math.isfinite(v))
                for v in row.values()
            ):
                raise ValueError("Use the same columns and flat JSON values in each row")
        return pa.Table.from_pylist(rows)
    raise ValueError("Unknown input format")


def mark(marker, *fields):
    """Progress for the parent: "<nonce> step <ms> <id>" or "<nonce> done <ms>"
    on its own line of the real stderr. Times are this container's monotonic
    clock, so only differences mean anything. Notebook prints also reach
    stderr; the leading newline keeps a marker off a partial printed line."""
    if marker:
        ms = int(time.monotonic() * 1000)
        sys.__stderr__.write("\n" + " ".join([marker, fields[0], str(ms), *fields[1:]]) + "\n")
        sys.__stderr__.flush()


def run(payload):
    marker = payload.get("marker")
    tables = {key: decode(value) for key, value in payload["data"].items()}
    outputs = {}
    schemas = {}
    remaining = 32768
    omit = set(payload.get("omit", []))
    for step in payload["steps"]:
        mark(marker, "step", step["id"])
        try:
            computed = evaluate(step, tables)
            tables.update(computed)
            for key, table in computed.items():
                if key not in omit:
                    outputs[key] = encode(table)
                if payload.get("describe") and remaining and table.num_columns <= 256:
                    info = {"rows": len(table), "columns": [f"{f.name} ({f.type})" for f in table.schema]}
                    size = len(json.dumps({key: info}))
                    if size <= remaining:
                        schemas[key] = info
                        remaining -= size
        except Exception as error:
            raise ValueError(f'{step["id"]}: {error}') from error
    mark(marker, "done")
    return {"outputs": outputs, "schemas": schemas} if payload.get("describe") else outputs


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        result = run(json.load(sys.stdin))
    json.dump(result, sys.stdout)
