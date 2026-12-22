"""Personal notebook worker. Only the parent process handles credentials."""
import argparse
import base64
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from urllib.parse import urlsplit

MAX_REPLY = 15 * 1024**2
MAX_INPUT = 10 * 1024**2
IMAGE = "models-notebook:local"


def public_inputs(plan, directory, host=None, heartbeat=None):
    tables = None
    values = {}
    remaining = 32 * 1024**2
    start = time.monotonic()
    next_check = start + 15
    # No cookie jar, bearer token, redirects or notebook-controlled URLs.
    client = opener()
    for alias, ref in plan["inputs"].items():
        upload = re.fullmatch(r"files/([a-zA-Z0-9]{12})@1", ref)
        if upload and host:
            now = time.monotonic()
            if now - start > 120:
                raise TimeoutError("Downloading notebook inputs exceeded two minutes")
            if heartbeat and now > next_check:
                heartbeat()
                next_check = now + 15
            url = host.rstrip("/") + "/api/v1/inputs/" + upload.group(1)
            with client.open(url, timeout=10) as response:
                fmt = response.headers.get("X-Table-Format")
                if fmt not in ("csv", "json"):
                    raise ValueError(f"Unknown format for {ref}")
                content = response.read(MAX_INPUT + 1)
        elif re.fullmatch(r"models/president-(2016|2020|2024)-county@medsl-v20", ref):
            if tables is None:
                manifest = json.loads((directory / "manifest.json").read_bytes())
                tables = {f'models/{row["id"]}@{row["revision"]}': row for row in manifest["tables"]}
            if ref not in tables:
                raise ValueError(f"Unavailable public input {ref}")
            path = tables[ref]["file"]
            if not re.fullmatch(r"objects/[0-9a-f]{64}\.arrow", path):
                raise ValueError("Invalid release file")
            content = (directory / path).read_bytes()
            if hashlib.sha256(content).hexdigest() != Path(path).stem:
                raise ValueError(f"Damaged public input {ref}")
            fmt = "arrow"
        else:
            raise ValueError(f"Unknown public input {ref}")
        remaining -= len(content)
        if len(content) > MAX_INPUT or remaining < 0:
            raise ValueError("Notebook inputs exceed 10 MiB per file or 32 MiB in total")
        encoded = base64.b64encode(content).decode("ascii")
        values[alias] = encoded if fmt == "arrow" else {"format": fmt, "data": encoded}
    return values


def compute(plan, directory, heartbeat, host=None):
    payload = {"steps": plan["steps"], "data": public_inputs(plan, directory, host, heartbeat)}
    name = "models-" + uuid.uuid4().hex
    command = [
        "docker", "run", "--rm", "-i", "--name", name, "--pull=never",
        "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--pids-limit=64", "--memory=1g", "--cpus=2", "--log-driver=none",
        "--tmpfs", "/tmp:rw,size=128m", IMAGE,
    ]
    with tempfile.TemporaryFile() as stdin, tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        stdin.write(json.dumps(payload).encode())
        stdin.seek(0)
        start = time.monotonic()
        next_check = start + 15
        child = subprocess.Popen(command, stdin=stdin, stdout=stdout, stderr=stderr)
        try:
            while child.poll() is None:
                now = time.monotonic()
                if now > start + 300:
                    raise TimeoutError("Run exceeded five minutes")
                if now > next_check:
                    heartbeat()
                    next_check = now + 15
                if os.fstat(stdout.fileno()).st_size > MAX_REPLY or os.fstat(stderr.fileno()).st_size > 1024**2:
                    raise ValueError("Run exceeded output limit")
                time.sleep(0.2)
        finally:
            if child.poll() is None:
                subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=10)
                child.kill()
                child.wait()
        if child.returncode:
            stderr.seek(max(0, os.fstat(stderr.fileno()).st_size - 1600))
            raise ValueError(stderr.read(1600).decode(errors="replace"))
        stdout.seek(0)
        result = json.loads(stdout.read(MAX_REPLY))
        if not isinstance(result, dict) or not all(isinstance(x, str) for x in result.values()):
            raise ValueError("Expected named Arrow tables")
        return result


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def opener():
    """No redirects, and a named client: Cloudflare rejects urllib's default
    User-Agent with error 1010 before the request reaches the host."""
    client = urllib.request.build_opener(NoRedirects())
    client.addheaders = [("User-Agent", "models-notebook-worker/1")]
    return client


def serve(args, token):
    client = opener()

    def post(action, **body):
        req = urllib.request.Request(args.host.rstrip("/") + "/api/v1/workers",
            json.dumps(dict(action=action, **body)).encode(),
            {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        with client.open(req, timeout=20) as response:
            if response.status != 204:
                return json.load(response)

    while True:
        job = post("claim")
        if job:
            key = dict(id=job["id"], lease=job["lease"])
            plan = job["plan"]
            print(f'Run {job["id"]}, revision {plan["revision"]}', flush=True)
            try:
                if plan["notebookId"] != args.notebook:
                    raise ValueError("This worker is paired to a different notebook")
                result = compute(plan, args.data, lambda: post("heartbeat", **key), args.host)
                post("complete", **key, outputs=result)
            except Exception as error:
                print(f"Run failed: {error!r}", file=sys.stderr)
                try:
                    post("fail", **key, error=str(error)[:1600] or "Execution failed")
                except urllib.error.HTTPError as report:
                    if report.code != 409:
                        raise
        if args.once:
            return
        if not job:
            time.sleep(2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="http://localhost:2700")
    parser.add_argument("--notebook", required=True, help="Only execute this notebook ID")
    parser.add_argument("--data", type=Path, default=Path("pipeline/dist/demo"))
    parser.add_argument("--once", action="store_true", help="Poll once and exit")
    args = parser.parse_args()
    url = urlsplit(args.host)
    local = url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")
    if not (url.scheme == "https" or local) or url.path.strip("/") or url.query or url.fragment or url.username:
        parser.error("Use an HTTPS origin or a local development host")
    token = os.environ.pop("MODELS_WORKER_TOKEN", "") or getpass.getpass("Worker token: ")
    serve(args, token)


if __name__ == "__main__":
    main()
