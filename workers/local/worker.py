# /// script
# requires-python = ">=3.10"
# dependencies = ["websockets>=13"]
# ///
"""Personal notebook worker. Use Docker by default or opt into native Python for trusted notebooks."""
import argparse
import base64
import contextlib
import getpass
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from urllib.parse import urlsplit

MAX_REPLY = 34 * 1024**2
MAX_ARROW = 25 * 1024**2
MAX_INPUT = 10 * 1024**2
IMAGE = "models-notebook:local"
USER_AGENT = "models-notebook-worker/1"
PHASES = ("inputs", "container", "step", "uploading")


class StaleRun(Exception):
    """The host gave this run's lease to another attempt or cancelled it."""


def transient(error):
    """Whether a failed host request is worth retrying: an outage, restart or
    garbled reply rather than the host's considered answer."""
    if isinstance(error, urllib.error.HTTPError):
        return error.code == 429 or error.code >= 500
    return isinstance(error, (OSError, http.client.HTTPException, json.JSONDecodeError))


class Progress:
    """Coalesced phase reports: at most one POST per interval, latest wins.
    Only a 409 (stale lease) stops the run; other failures are logged."""

    def __init__(self, send=None, interval=0.2):
        self.send, self.interval = send, interval
        self.last = float("-inf")
        self.pending = None

    def __call__(self, phase, step=None, force=False):
        assert phase in PHASES
        self.pending = dict(phase=phase, **({"step": step} if step is not None else {}))
        self.flush(force)

    def flush(self, force=False):
        now = time.monotonic()
        if self.pending is None or self.send is None or (not force and now - self.last < self.interval):
            return
        body, self.pending, self.last = self.pending, None, now
        try:
            self.send(**body)
        except urllib.error.HTTPError as error:
            if error.code == 409:
                raise StaleRun("The host no longer accepts this run") from error
            print(f"Progress report failed: HTTP {error.code}", file=sys.stderr)
        except (OSError, http.client.HTTPException, ValueError) as error:
            print(f"Progress report failed: {error!r}", file=sys.stderr)


class Markers:
    """Reads compute.py's "<nonce> step <ms> <id>" / "<nonce> done <ms>" lines
    from the growing stderr file. Unknown step IDs are ignored, so notebook
    output can at worst mislabel its own progress."""

    def __init__(self, nonce, step_ids, progress):
        self.prefix = nonce + " "
        self.step_ids = set(step_ids)
        self.progress = progress
        self.offset = 0
        self.partial = b""
        self.current = None  # (step id, container ms or None, host monotonic)
        self.steps = {}

    def end(self, container_ms=None):
        if self.current:
            step, started_ms, started = self.current
            if container_ms is not None and started_ms is not None:
                self.steps[step] = max(0, container_ms - started_ms)
            else:
                self.steps[step] = max(0, round((time.monotonic() - started) * 1000))
            self.current = None

    def read(self, file):
        size = os.fstat(file.fileno()).st_size
        if size <= self.offset:
            return
        file.seek(self.offset)
        chunk = self.partial + file.read(size - self.offset)
        self.offset = size
        *lines, self.partial = chunk.split(b"\n")
        for line in lines:
            self.line(line.decode(errors="replace"))

    def line(self, text):
        if not text.startswith(self.prefix):
            return
        fields = text[len(self.prefix):].split(" ", 2)
        try:
            ms = int(fields[1])
        except (IndexError, ValueError):
            ms = None
        if fields[0] == "done" and len(fields) == 2:
            self.end(ms)
        elif fields[0] == "step" and len(fields) == 3 and fields[2] in self.step_ids and fields[2] not in self.steps:
            self.end(ms)
            self.current = (fields[2], ms, time.monotonic())
            self.progress("step", fields[2])

    def strip(self, text):
        return "\n".join(line for line in text.splitlines() if not line.startswith(self.prefix)).strip()


def load_inputs(plan, directory, read_input=None, heartbeat=None):
    tables = None
    values = {}
    remaining = 32 * 1024**2
    start = time.monotonic()
    next_check = start + 15
    for alias, ref in plan["inputs"].items():
        remote = re.fullmatch(r"(?:files|frozen)/[a-zA-Z0-9]{12}@1|datasets/[a-zA-Z0-9]{12}@[1-9][0-9]{0,8}", ref)
        if remote and read_input:
            now = time.monotonic()
            if now - start > 120:
                raise TimeoutError("Downloading notebook inputs exceeded two minutes")
            if heartbeat and now > next_check:
                heartbeat()
                next_check = now + 15
            # Only the parent can read a leased alias from the configured host.
            fmt, content = read_input(alias)
            expected = ("csv", "json") if ref.startswith("files/") else ("arrow",)
            if fmt not in expected:
                raise ValueError(f"Unknown format for {ref}")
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
            raise ValueError(f"Unknown notebook input {ref}")
        remaining -= len(content)
        if len(content) > (MAX_ARROW if fmt == "arrow" else MAX_INPUT) or remaining < 0:
            raise ValueError("Inputs exceed 10 MiB per file, 25 MiB per Arrow table or 32 MiB in total")
        encoded = base64.b64encode(content).decode("ascii")
        values[alias] = encoded if fmt == "arrow" else {"format": fmt, "data": encoded}
    return values


@contextlib.contextmanager
def runner(native, **streams):
    with contextlib.ExitStack() as stack:
        if native:
            # Minimize accidental inheritance. This process still runs as the user.
            scratch = stack.enter_context(tempfile.TemporaryDirectory(prefix="models-"))
            env = dict(PATH=os.defpath, HOME=scratch, TMPDIR=scratch,
                       OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
            command = [sys.executable, "-I", "-B", str(Path(__file__).resolve().with_name("compute.py"))]
            child = subprocess.Popen(command, cwd=scratch, env=env, start_new_session=True, **streams)
        else:
            name = "models-" + uuid.uuid4().hex
            child = subprocess.Popen([
                "docker", "run", "--rm", "-i", "--name", name, "--pull=never",
                "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
                "--pids-limit=64", "--memory=1g", "--cpus=2", "--log-driver=none",
                "--tmpfs", "/tmp:rw,size=128m", IMAGE,
            ], **streams)
        try:
            yield child
        finally:
            if native and os.name == "posix":
                # Clean up subprocesses even after the cell itself has exited.
                with contextlib.suppress(ProcessLookupError):
                    os.killpg(child.pid, signal.SIGKILL)
            if child.poll() is None:
                try:
                    if not native:
                        subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=10)
                finally:
                    child.kill()
                    child.wait()


def compute(plan, directory, heartbeat, read_input=None, progress=None, native=False):
    """Run the plan in a fresh process. Returns Arrow tables,
    step durations and optional column descriptions."""
    progress = progress or Progress()
    progress("inputs")
    nonce = uuid.uuid4().hex
    payload = {"steps": plan["steps"], "marker": nonce, "omit": plan.get("omit", []), "describe": True,
               "data": load_inputs(plan, directory, read_input, heartbeat)}
    markers = Markers(nonce, [step["id"] for step in plan["steps"]], progress)
    if not native:
        progress("container")
    with tempfile.TemporaryFile() as stdin, tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        stdin.write(json.dumps(payload).encode())
        stdin.seek(0)
        start = time.monotonic()
        next_check = start + 15
        with runner(native, stdin=stdin, stdout=stdout, stderr=stderr) as child:
            while child.poll() is None:
                now = time.monotonic()
                if now > start + 300:
                    raise TimeoutError("Run exceeded five minutes")
                if now > next_check:
                    heartbeat()
                    next_check = now + 15
                if os.fstat(stdout.fileno()).st_size > MAX_REPLY or os.fstat(stderr.fileno()).st_size > 1024**2:
                    raise ValueError("Run exceeded the 25 MiB result or 1 MiB log limit")
                markers.read(stderr)
                progress.flush()
                time.sleep(0.2)
        markers.read(stderr)
        markers.end()  # a step that never reached "done" ends at exit
        if child.returncode:
            progress.flush(force=True)  # tell the host which step failed
            size = os.fstat(stderr.fileno()).st_size
            stderr.seek(max(0, size - 4096))
            text = markers.strip(stderr.read(4096).decode(errors="replace"))
            raise ValueError(text[-1600:])
        stdout.seek(0)
        if os.fstat(stdout.fileno()).st_size > MAX_REPLY:
            raise ValueError("Notebook results exceed 25 MiB. Add a Clear intermediates block.")
        result = json.loads(stdout.read(MAX_REPLY))
        schemas = {}
        if isinstance(result, dict) and isinstance(result.get("outputs"), dict):
            schemas = result.get("schemas", {})
            result = result["outputs"]
        if not isinstance(result, dict) or not all(isinstance(x, str) for x in result.values()):
            raise ValueError("Expected named Arrow tables")
        return result, markers.steps, schemas


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def opener():
    """No redirects, and a named client: Cloudflare rejects urllib's default
    User-Agent with error 1010 before the request reaches the host."""
    client = urllib.request.build_opener(NoRedirects())
    client.addheaders = [("User-Agent", USER_AGENT)]
    return client


class Wake:
    """A WebSocket doorbell. The host sends {"type":"wake"} when a run may be
    waiting; claims still go over HTTP. Without the socket (no `websockets`,
    a refused handshake or a dropped connection) the worker polls instead."""

    PING = 30

    def __init__(self, host, token, connect=None, sleep=time.sleep):
        url = urlsplit(host)
        scheme = "wss" if url.scheme == "https" else "ws"
        self.url = f"{scheme}://{url.netloc}/api/v1/events"
        self.token = token
        self.connect = connect
        self.sleep = sleep
        self.event = threading.Event()
        self.connected = threading.Event()

    def start(self):
        threading.Thread(target=self.run, name="wake", daemon=True).start()
        return self

    def wait(self):
        """Block until woken or the polling interval passes, then re-arm."""
        self.event.wait(self.PING if self.connected.is_set() else 2)
        self.event.clear()

    def run(self):
        connect = self.connect
        if connect is None:
            try:
                from websockets.sync.client import connect
            except ImportError:
                print("Install websockets for instant pickup. Polling every 2 seconds.", file=sys.stderr)
                return
        delay = 1
        while True:
            try:
                with connect(self.url, additional_headers={"Authorization": "Bearer " + self.token},
                             user_agent_header=USER_AGENT, ping_interval=None, open_timeout=10) as socket:
                    self.connected.set()
                    self.event.set()  # claim anything queued while disconnected
                    delay = 1
                    print("Connected. Waiting for runs.", flush=True)
                    self.listen(socket)
            except Exception as error:
                status = getattr(getattr(error, "response", None), "status_code", None)
                if status in (401, 403):
                    print(f"The host refused the event socket (HTTP {status}). "
                          "Polling every 2 seconds instead.", file=sys.stderr)
                    return
                if self.connected.is_set() or delay == 1:
                    reason = f"HTTP {status}" if status else type(error).__name__
                    print(f"Event socket unavailable ({reason}). Polling until it reconnects.", file=sys.stderr)
            finally:
                self.connected.clear()
                self.event.set()  # poll once now rather than after a long wait
            self.sleep(delay)
            delay = min(delay * 2, 30)

    def listen(self, socket):
        last_heard = time.monotonic()
        while True:
            try:
                message = socket.recv(timeout=self.PING)
            except TimeoutError:
                if time.monotonic() - last_heard > 2 * self.PING + 5:
                    raise ConnectionError("No reply to pings")
                socket.send("ping")  # answered by the host without waking it
                continue
            last_heard = time.monotonic()
            try:
                kind = json.loads(message).get("type") if message != "pong" else None
            except (ValueError, AttributeError):
                kind = None
            if kind == "wake":
                self.event.set()


def request_body(action, body):
    """Use binary framing for large Arrow uploads to bound host memory."""
    if action == "complete" and sum(map(len, body["outputs"].values())) > 8 * 1024**2:
        tables = {key: base64.b64decode(data, validate=True) for key, data in body["outputs"].items()}
        if sum(map(len, tables.values())) > MAX_ARROW:
            raise ValueError("Notebook results exceed 25 MiB. Add a Clear intermediates block.")
        meta = {key: value for key, value in body.items() if key != "outputs"}
        header = json.dumps(dict(action=action, sizes={key: len(data) for key, data in tables.items()}, **meta)).encode()
        return b"".join([len(header).to_bytes(4, "big"), header, *tables.values()]), "application/octet-stream"
    return json.dumps(dict(action=action, **body)).encode(), "application/json"


def serve(args, token, wake=None, sleep=time.sleep):
    """Claim and execute runs until stopped. Host outages are waited out; only
    a rejected credential ends the loop."""
    client = opener()

    def post(action, **body):
        data, content_type = request_body(action, body)
        req = urllib.request.Request(args.host.rstrip("/") + "/api/v1/workers", data,
            {"Authorization": "Bearer " + token, "Content-Type": content_type})
        with client.open(req, timeout=20) as response:
            if action == "input":
                fmt = response.headers.get("X-Table-Format")
                return fmt, response.read((MAX_ARROW if fmt == "arrow" else MAX_INPUT) + 1)
            if response.status != 204:
                return json.load(response)

    def report(action, **body):
        """Deliver a result across a short outage. The lease lasts a minute;
        after that the host offers the run again."""
        for delay in (1, 2, 4, 8, 15, 15, None):
            try:
                return post(action, **body)
            except Exception as error:
                if isinstance(error, urllib.error.HTTPError) and error.code == 413 and action == "complete":
                    raise ValueError("Notebook results exceed 25 MiB. Add a Clear intermediates block or return fewer rows.") from error
                if delay is None or not transient(error):
                    raise
                print(f"Could not send results ({error}). Retrying in {delay}s.", file=sys.stderr)
                sleep(delay)

    def heartbeat(**key):
        try:
            post("heartbeat", **key)
        except Exception as error:
            if isinstance(error, urllib.error.HTTPError) and error.code == 409:
                raise StaleRun("The host no longer accepts this run") from error
            if not transient(error):
                raise
            print(f"Heartbeat failed: {error}", file=sys.stderr)

    if wake is None and not args.once:
        wake = Wake(args.host, token).start()
    delay = 1
    while True:
        try:
            job = post("claim")
        except (OSError, http.client.HTTPException, ValueError) as error:
            if isinstance(error, urllib.error.HTTPError) and error.code == 401:
                sys.exit("The host rejected this worker's token. Register a worker again and restart.")
            if args.once:
                raise
            if delay == 1:
                print(f"Host unavailable ({error}). Retrying until it returns.", file=sys.stderr)
            sleep(delay)
            delay = min(delay * 2, 10)
            continue
        if delay > 1:
            print("Host available again.", flush=True)
            delay = 1
        if job:
            key = dict(id=job["id"], lease=job["lease"])
            plan = job["plan"]
            print(f'Run {job["id"]}, notebook {plan["notebookId"]}, revision {plan["revision"]}', flush=True)
            progress = Progress(lambda **body: post("progress", **key, **body))
            try:
                if args.notebook and plan["notebookId"] not in args.notebook:
                    raise ValueError("This worker was started with --notebook for a different notebook")
                started = time.monotonic()
                result, steps, schemas = compute(plan, args.data, lambda: heartbeat(**key),
                                                 lambda alias: post("input", alias=alias, **key), progress,
                                                 args.native)
                progress("uploading", force=True)
                report("complete", **key, outputs=result, steps=steps, schemas=schemas)
                print(f"Finished in {time.monotonic() - started:.1f}s", flush=True)
            except StaleRun:
                print("Run cancelled or reassigned by the host", file=sys.stderr)
            except Exception as error:
                print(f"Run failed: {error!r}", file=sys.stderr)
                try:
                    report("fail", **key, error=str(error)[:1600] or "Execution failed")
                except Exception as failure:
                    # Nothing more to do for this run. Stay up for the next one.
                    if not (isinstance(failure, urllib.error.HTTPError) and failure.code == 409):
                        print(f"Could not report the failure: {failure}", file=sys.stderr)
        if args.once:
            return
        if not job:
            wake.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="http://localhost:2700")
    parser.add_argument("--notebook", action="append", help="Restrict to a notebook ID. Repeat for multiple notebooks.")
    parser.add_argument("--native", action="store_true",
                        help="Run trusted notebooks as your OS user with network and file access, without Docker")
    parser.add_argument("--data", type=Path, default=Path("pipeline/dist/demo"))
    parser.add_argument("--once", action="store_true", help="Poll once and exit")
    args = parser.parse_args()
    url = urlsplit(args.host)
    local = url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")
    if not (url.scheme == "https" or local) or url.path.strip("/") or url.query or url.fragment or url.username:
        parser.error("Use an HTTPS origin or a local development host")
    if args.native:
        import importlib.util
        if any(importlib.util.find_spec(pkg) is None for pkg in ("duckdb", "pyarrow", "pandas", "sklearn")):
            parser.error("Use uv run --python 3.12 --with-requirements workers/local/requirements.txt "
                         "workers/local/worker.py --native")
        print("Native Python runs notebook code with your user account's access to files and the network. "
              "Only run trusted notebooks.", file=sys.stderr)
    token = os.environ.pop("MODELS_WORKER_TOKEN", "") or getpass.getpass("Worker token: ")
    try:
        serve(args, token)
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
