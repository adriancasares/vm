"""One trusted SQL/Python/input block. Arrow moves between processes on disk."""

import csv
import datetime
import decimal
import hashlib
import json
import math
from pathlib import Path
import sys
import traceback

import pyarrow as pa

PREVIEW_LIMIT = 8 * 1024 * 1024
SAMPLE_LIMIT = 16 * 1024
SAMPLE_ROWS = 5


def load(path):
    kind = path.suffix.lower()
    if kind == ".parquet":
        import pyarrow.parquet as pq
        parquet = pq.ParquetFile(path)
        return pa.RecordBatchReader.from_batches(parquet.schema_arrow, parquet.iter_batches())
    if kind == ".csv":
        import pyarrow.csv as pc
        with path.open(encoding="utf-8-sig", newline="") as source:
            names = next(csv.reader(source), [])
        if not names or len(set(names)) != len(names) or any(not name.strip() for name in names):
            raise ValueError("CSV headers must be nonempty and unique")
        # IDs such as 01001 must survive the import exactly.
        return pc.open_csv(path, convert_options=pc.ConvertOptions(column_types={k: pa.string() for k in names}))
    if kind == ".json":
        if path.stat().st_size > 32 * 1024 * 1024:
            raise ValueError("Convert JSON larger than 32 MiB to Parquet, Arrow or CSV before importing")
        rows = json.loads(path.read_text(encoding="utf-8-sig"))
        if not isinstance(rows, list) or not rows or any(
            not isinstance(row, dict) or not row or row.keys() != rows[0].keys() for row in rows
        ):
            raise ValueError("Expected an array of records with the same fields")
        return pa.Table.from_pylist(rows)
    if kind == ".arrow":
        return pa.ipc.open_file(pa.memory_map(str(path))).read_all()
    raise ValueError("Expected a .json, .csv, .parquet or .arrow table")


def value(x):
    if isinstance(x, (datetime.date, datetime.time)):
        return x.isoformat()
    if isinstance(x, float) and not math.isfinite(x):
        return None
    if isinstance(x, int) and abs(x) > 9007199254740991:
        return str(x)
    if isinstance(x, decimal.Decimal):
        return value(int(x)) if x.is_finite() and x == x.to_integral_value() else str(x)
    if isinstance(x, datetime.timedelta):
        return str(x)
    if isinstance(x, bytes):
        return x.hex()
    if isinstance(x, (tuple, list)):
        return [value(i) for i in x]
    if isinstance(x, dict):
        return {k: value(v) for k, v in x.items()}
    return x


def persist(result, path):
    if isinstance(result, list):
        result = pa.Table.from_pylist(result)
    elif isinstance(result, dict):
        result = pa.table(result)
    elif isinstance(result, pa.RecordBatch):
        result = pa.Table.from_batches([result])
    elif not isinstance(result, (pa.Table, pa.RecordBatchReader)):
        result = pa.Table.from_pandas(result, preserve_index=False)
    schema = result.schema
    if not schema.names or any(not n.strip() for n in schema.names) or len(set(schema.names)) != len(schema.names):
        raise ValueError("Give every output column a distinct nonempty name")

    batches = result.to_batches(max_chunksize=65536) if isinstance(result, pa.Table) else result
    count = 0
    with pa.ipc.new_file(str(path), schema) as writer:
        for batch in batches:
            count += batch.num_rows
            writer.write_batch(batch)

    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    table = load(path)
    sample = value(table.slice(0, SAMPLE_ROWS).to_pylist())
    while sample and len(json.dumps(sample, default=str)) > SAMPLE_LIMIT:
        sample.pop()
    # Keep large Arrow results on disk. Never send a truncated table as a
    # model's input, since doing so silently changes the answer.
    browser = path.with_suffix(".json")
    if table.nbytes <= PREVIEW_LIMIT:
        with browser.open("wb") as sink:
            sink.write(b"[")
            first = True
            for batch in table.to_batches(max_chunksize=1024):
                chunk = json.dumps(value(batch.to_pylist()), default=str, allow_nan=False,
                                   separators=(",", ":")).encode()[1:-1]
                if chunk:
                    if not first:
                        sink.write(b",")
                    first = False
                    sink.write(chunk)
                if sink.tell() >= PREVIEW_LIMIT:
                    break
            sink.write(b"]")
        if browser.stat().st_size > PREVIEW_LIMIT:
            browser.unlink()
    return {"bytes": path.stat().st_size, "hash": digest, "rows": count, "columns": schema.names, "sample": sample}


def explain(job, error):
    """Point at the author's code. Library frames only bury the message."""
    if job["language"] != "python":
        return str(error).strip() or type(error).__name__
    lines = (job.get("code") or "").splitlines()
    frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == job["id"]]
    where = [f"line {f.lineno}: {lines[f.lineno - 1].strip()}" for f in frames if f.lineno and f.lineno <= len(lines)]
    return "\n".join([*where, "".join(traceback.format_exception_only(error)).strip()])


def evaluate(job):
    results = {}

    def output(data, name=None):
        if name not in (job["outputs"] or [None]):
            raise ValueError(f"Undeclared output {name}")
        key = job["id"] if name is None else f'{job["id"]}.{name}'
        if key in results:
            raise ValueError(f"Duplicate output {key}")
        results[key] = persist(data, Path(job["out"]) / (key + ".arrow"))

    if job["language"] == "input":
        output(load(Path(job["file"])))
    else:
        inputs = {alias: Path(path) if alias in job["raw"] else load(Path(path))
                  for alias, path in job["inputs"].items()}
        if job["language"] == "sql":
            import duckdb
            if len(job["outputs"]) > 1:
                raise ValueError("SQL only produces one table")
            with duckdb.connect(config={"enable_external_access": False, "threads": 2}) as db:
                for alias, table in inputs.items():
                    db.register(alias, table)
                query = db.sql(job["code"])
                if query is None:
                    raise ValueError("SQL must return a table")
                output(query.to_arrow_reader(), *(job["outputs"] or [None]))
        elif job["language"] == "python":
            exec(compile(job["code"], job["id"], "exec"), {"inputs": inputs, "output": output})
        else:
            raise ValueError("Invalid block language")
    if len(results) != (len(job["outputs"]) or 1):
        raise ValueError("Emit each declared table using output(table, name)")
    return results


if __name__ == "__main__":
    job = json.load(sys.stdin)
    try:
        results = evaluate(job)
        Path(job["result"]).write_text(json.dumps(results, default=str, allow_nan=False))
    except Exception as error:
        # Stderr also carries uv's install log, so report the error separately.
        Path(job["result"]).write_text(json.dumps({"error": explain(job, error)[-4096:]}))
        sys.exit(1)
