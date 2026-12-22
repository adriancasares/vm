"""Run inside the disposable container. No credentials or host mounts."""
import base64
import contextlib
import io
import json
import sys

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


def run(payload):
    tables = {key: pa.ipc.open_file(base64.b64decode(value)).read_all()
              for key, value in payload["data"].items()}
    outputs = {}
    for step in payload["steps"]:
        try:
            computed = evaluate(step, tables)
            tables.update(computed)
            outputs.update({key: encode(table) for key, table in computed.items()})
        except Exception as error:
            raise ValueError(f'{step["id"]}: {error}') from error
    return outputs


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        result = run(json.load(sys.stdin))
    json.dump(result, sys.stdout)
