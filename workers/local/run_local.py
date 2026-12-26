"""Execute a notebook for the votermodels CLI. The worker never starts this file, so
a plan from the host cannot name a local path. See packages/cli."""
import base64
import contextlib
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import compute
import pyarrow as pa


def contents_hash(table):
    """SHA-256 of the schema and ordered values, independent of Arrow framing."""
    digest = hashlib.sha256()

    def line(value):
        text = json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
        digest.update(text.encode() + b"\n")

    line([[field.name, str(field.type)] for field in table.schema])
    for batch in table.to_batches(max_chunksize=65536):
        columns = [column.to_pylist() for column in batch.columns]
        for i in range(batch.num_rows):
            line([column[i] for column in columns])
    return digest.hexdigest()


def load(source):
    data = base64.b64encode(Path(source["path"]).read_bytes()).decode("ascii")
    return compute.decode(data if source["format"] == "arrow" else {"format": source["format"], "data": data})


def main(job):
    plan = json.loads(job.read_text())
    out = job.parent / "out"
    out.mkdir()
    tables = {alias: load(source) for alias, source in plan["tables"].items()}
    tables.update((alias, Path(path)) for alias, path in plan["raw"].items())
    results = {}
    for step in plan["steps"]:
        print("Running " + step["id"], file=sys.stderr, flush=True)
        computed = compute.evaluate(step, tables)
        tables.update(computed)
        for name, table in computed.items():
            with pa.ipc.new_file(out / f"{name}.arrow", table.schema) as writer:
                writer.write_table(table)
            results[name] = {"rows": len(table)}
            try:
                results[name]["hash"] = contents_hash(table)
            except (TypeError, ValueError) as error:  # dates, bytes, NaN
                results[name]["error"] = str(error)
    (job.parent / "results.json").write_text(json.dumps(results))


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        main(Path(sys.argv[1]))
