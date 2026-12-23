import argparse
import base64
import builtins
import io
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
import sys
import tempfile
from threading import Thread
import urllib.error
from pathlib import Path
import unittest
from unittest.mock import patch

import worker
from worker import Markers, Progress, StaleRun, Wake, load_inputs

NATIVE = "--native" in sys.argv
if NATIVE:
    sys.argv.remove("--native")


def compute(*args):
    return worker.compute(*args, native=NATIVE)


ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "pipeline/dist/demo"
EXAMPLE = ROOT / "examples/notebooks/county-clusters"


class WorkerTests(unittest.TestCase):
    @unittest.skipUnless(NATIVE, "run with --native to test host networking")
    def test_native_fetch_and_fresh_working_directory(self):
        class CSV(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"id,votes\n01001,42\n")

        with HTTPServer(("127.0.0.1", 0), CSV) as server:
            thread = Thread(target=server.serve_forever)
            thread.start()
            try:
                plan = {"inputs": {}, "steps": [
                    dict(id="votes", language="python", inputs={}, outputs=[], code=f"""
import os, pandas as pd
assert "MODELS_WORKER_TOKEN" not in os.environ
assert "TEST_SECRET" not in os.environ
assert not os.path.exists("previous")
open("previous", "w").close()
df = pd.read_csv("http://127.0.0.1:{server.server_port}/votes.csv", dtype=str)
assert df.id.tolist() == ["01001"]
output(df)
"""),
                    dict(id="total", language="sql", inputs={"v": "votes"}, outputs=[],
                         code="select sum(votes::integer) from v")]}
                with patch.dict(os.environ, MODELS_WORKER_TOKEN="secret", TEST_SECRET="secret"):
                    for _ in range(2):
                        outputs, _, schemas = compute(plan, lambda: None)
                        self.assertEqual(set(outputs), {"votes", "total"})
                        self.assertEqual(schemas["total"]["rows"], 1)
            finally:
                server.shutdown()
                thread.join()

    def test_rejects_unlisted_input(self):
        with self.assertRaisesRegex(ValueError, "Unknown notebook input"):
            load_inputs({"inputs": {"file": "../../private"}})

    def test_binary_result_upload(self):
        raw = b"a" * (7 * 1024**2)
        body = dict(id="job", outputs={"one": base64.b64encode(raw).decode(), "two": "Yg=="})
        data, mime = worker.request_body("complete", body)
        self.assertEqual(mime, "application/octet-stream")
        offset = 4 + int.from_bytes(data[:4], "big")
        self.assertEqual(json.loads(data[4:offset]), dict(action="complete", id="job", sizes={"one": len(raw), "two": 1}))
        self.assertEqual(data[offset:], raw + b"b")
        with patch("worker.MAX_ARROW", 10), self.assertRaisesRegex(ValueError, "25 MiB"):
            worker.request_body("complete", body)

    def test_omitted_table_still_feeds_its_consumer(self):
        plan = {"inputs": {}, "omit": ["data.large"], "steps": [
            dict(id="data", language="python", inputs={}, outputs=["large", "small"], code="""
import pyarrow as pa
output(pa.table({"v": [1, 2]}), "large")
output(pa.table({"v": [3]}), "small")
"""),
            dict(id="summary", language="sql", inputs={"rows": "data.large"}, outputs=[],
                 code="select sum(v) from rows"),
        ]}
        outputs, _, schemas = compute(plan, lambda: None)
        self.assertEqual(set(outputs), {"data.small", "summary"})
        self.assertEqual(schemas["data.large"], {"rows": 2, "columns": ["v (int64)"]})

    def test_hosted_inputs(self):
        def read_input(alias):
            return {
                "votes": ("csv", b"id,votes\r\n01001,42\r\n"),
                "meta": ("json", b'[{"id":"01001", "active":true,"value":null}]'),
                "table": ("json", b'[{"id":["01001"]}]'),
            }[alias]

        plan = {"inputs": {"votes": "files/csv000000001@1", "meta": "files/json00000001@1"}, "steps": [
            dict(id="checks", language="python", inputs={"a": "votes", "b": "meta"}, outputs=[], code="""
assert inputs['a'].to_pylist() == [{"id":"01001","votes":"42"}]
assert inputs['b'].to_pylist() == [{"id":"01001","active":True,"value":None}]
output(inputs['a'])
""")]}
        data = compute(plan, lambda: None, read_input)[0]["checks"]
        with patch("worker.MAX_INPUT", 8), self.assertRaisesRegex(ValueError, "exceed"):
            load_inputs(plan, read_input)
        with self.assertRaisesRegex(ValueError, "flat JSON"):
            compute({"inputs": {"table": "files/nested000001@1"}, "steps": []}, lambda: None, read_input)
        # A published dataset and its frozen fork can both round-trip as Arrow.
        inputs = {"a": "datasets/dataset00001@42", "b": "frozen/dataset00001@1"}
        arrow = lambda alias: ("arrow", base64.b64decode(data))
        self.assertEqual(load_inputs({"inputs": inputs}, arrow), {"a": data, "b": data})
        with self.assertRaisesRegex(ValueError, "Unknown format"):
            load_inputs(plan, arrow)
        with self.assertRaisesRegex(ValueError, "Unknown notebook input"):
            load_inputs({"inputs": {"a": "datasets/dataset00001@latest"}}, arrow)

    def test_lease_scoped_download_rejects_redirects(self):
        requests = []
        job = {"id": "job", "lease": "lease", "plan": {"notebookId": "nb", "revision": "1",
               "inputs": {"votes": "files/csv000000001@1"}, "steps": []}}

        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                requests.append((self.path, self.headers.get("Authorization"), body))
                if body["action"] == "claim":
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(json.dumps(job).encode())
                elif body["action"] == "input":
                    self.send_response(302)
                    self.send_header("Location", "/private")
                    self.end_headers()
                else:
                    self.send_response(204)
                    self.end_headers()

            def do_GET(self):
                requests.append((self.path, self.headers.get("Authorization"), {}))
                self.send_error(401)

        with HTTPServer(("127.0.0.1", 0), Fixture) as server:
            thread = Thread(target=server.serve_forever)
            thread.start()
            try:
                args = argparse.Namespace(host="http://127.0.0.1:" + str(server.server_port),
                                          notebook=None, once=True, native=NATIVE)
                with patch("sys.stdout", io.StringIO()), patch("sys.stderr", io.StringIO()):
                    worker.serve(args, "tok")
            finally:
                server.shutdown()
                thread.join()
        self.assertTrue(all(path == "/api/v1/workers" and auth == "Bearer tok" for path, auth, _ in requests))
        self.assertEqual(requests[-2][2], {"id": "job", "lease": "lease", "alias": "votes", "action": "input"})
        self.assertEqual(requests[-1][2]["action"], "fail")

    def test_county_clusters(self):
        refs = {f"votes{year}": f"datasets/USPres20{year}Co@1" for year in (16, 20, 24)}
        plan = {"inputs": refs, "steps": [
            dict(id="features", language="sql", inputs={k: k for k in refs},
                 code=(EXAMPLE / "features.sql").read_text(), outputs=[]),
            dict(id="clusters", language="python", inputs={"features": "features"},
                 code=(EXAMPLE / "cluster.py").read_text(), outputs=[]),
            dict(id="checks", language="python", inputs={"c": "clusters"}, outputs=["verified"], code="""
import os
assert 'MODELS_WORKER_TOKEN' not in os.environ
assert len(inputs['c']) == 3104
assert len(set(inputs['c']['cluster'].to_pylist())) == 6
output(inputs['c'], 'verified')
""")]}
        # Simulate the leased host downloads using the real map release.
        manifest = json.loads((DATA / "manifest.json").read_text())
        files = {row["id"]: DATA / row["file"] for row in manifest["tables"]}

        def download(alias):
            return "arrow", files[f"president-20{alias[-2:]}-county"].read_bytes()
        result, steps, _ = compute(plan, lambda: None, download)
        self.assertEqual(set(result), {"features", "clusters", "checks.verified"})
        self.assertEqual(list(steps), ["features", "clusters", "checks"])
        for value in result.values():
            self.assertTrue(base64.b64decode(value).startswith(b"ARROW1"))


class ProgressTests(unittest.TestCase):
    def test_markers(self):
        calls = []
        markers = Markers("n0nce", ["a", "b"], lambda phase, step=None: calls.append((phase, step)))
        with tempfile.TemporaryFile() as err:
            err.write(b"user print\n\nn0nce step 1000 a\nn0nce step 1100 evil\nn0nce st")
            err.flush()
            markers.read(err)
            self.assertEqual(calls, [("step", "a")])
            err.write(b"ep 1250 b\nnot n0nce step 1 a\nn0nce step 1300 a\nn0nce done 1700\n")
            err.flush()
            markers.read(err)
        # Unknown and repeated steps are ignored; durations use container time.
        self.assertEqual(calls, [("step", "a"), ("step", "b")])
        self.assertEqual(markers.steps, {"a": 250, "b": 450})
        self.assertEqual(markers.strip("x\nn0nce step 1 a\ny\n"), "x\ny")

    def test_progress_coalesces_and_stops_on_409(self):
        sent = []
        progress = Progress(lambda **body: sent.append(body), interval=60)
        progress("inputs")
        progress("container")
        progress("step", "a")
        self.assertEqual(sent, [{"phase": "inputs"}])
        progress.flush()
        self.assertEqual(len(sent), 1)
        progress("uploading", force=True)
        self.assertEqual(sent[-1], {"phase": "uploading"})

        def refuse(code):
            def send(**_body):
                raise urllib.error.HTTPError("http://h", code, "x", {}, io.BytesIO())
            return send
        with patch("sys.stderr", io.StringIO()):
            Progress(refuse(500))("inputs")  # logged, run continues
        with self.assertRaises(StaleRun):
            Progress(refuse(409))("inputs")


class Stop(Exception):
    pass


class WakeTests(unittest.TestCase):
    def test_polls_without_websockets(self):
        real = builtins.__import__

        def no_websockets(name, *args, **kwargs):
            if name.startswith("websockets"):
                raise ImportError(name)
            return real(name, *args, **kwargs)
        wake = Wake("https://example.test", "token")
        with patch("builtins.__import__", no_websockets), patch("sys.stderr", io.StringIO()) as err:
            wake.run()
        self.assertFalse(wake.connected.is_set())
        self.assertIn("Polling every 2 seconds", err.getvalue())

    def test_reconnects_with_backoff_and_stops_on_401(self):
        delays = []
        attempts = []

        def sleep(delay):
            delays.append(delay)

        class Refused(Exception):
            response = type("R", (), {"status_code": 401})()

        def connect(url, **options):
            attempts.append((url, options["additional_headers"], options["user_agent_header"]))
            if len(attempts) < 7:
                raise OSError("down")
            raise Refused()
        wake = Wake("http://localhost:2700", "secret", connect=connect, sleep=sleep)
        with patch("sys.stderr", io.StringIO()) as err:
            wake.run()
        self.assertEqual(delays, [1, 2, 4, 8, 16, 30])
        self.assertEqual(attempts[0], ("ws://localhost:2700/api/v1/events",
                                       {"Authorization": "Bearer secret"}, "models-notebook-worker/1"))
        self.assertIn("HTTP 401", err.getvalue())
        self.assertFalse(wake.connected.is_set())

    def test_wake_message_and_ping(self):
        wake = Wake("https://example.test", "token", sleep=lambda _d: (_ for _ in ()).throw(Stop()))
        sent = []
        seen = []

        class Socket:
            replies = iter([TimeoutError(), "pong", '{"type":"other"}', '{"type":"wake"}', Stop()])

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def recv(self, timeout):
                reply = next(self.replies)
                seen.append((wake.connected.is_set(), wake.event.is_set()))
                wake.event.clear()
                if isinstance(reply, Exception):
                    raise reply
                return reply

            def send(self, text):
                sent.append(text)
        wake.connect = lambda url, **options: Socket()
        with patch("sys.stdout", io.StringIO()), patch("sys.stderr", io.StringIO()), self.assertRaises(Stop):
            wake.run()
        self.assertEqual(sent, ["ping"])
        self.assertTrue(seen[0][0])  # connected while listening
        self.assertTrue(seen[0][1])  # first claim right after connecting
        self.assertEqual([s[1] for s in seen[1:]], [False, False, False, True])
        self.assertFalse(wake.connected.is_set())


class ServeTests(unittest.TestCase):
    def test_reports_progress_and_step_times(self):
        posts = []
        job = {"id": "run1", "lease": "lease1", "plan": {"notebookId": "nb", "revision": "r1", "inputs": {"votes": "files/csv000000001@1"}, "steps": [
            dict(id="slow", language="python", inputs={"v": "votes"}, outputs=[], code="""
import time, pandas
assert inputs["v"].to_pylist() == [{"id": "01001"}]
print("n0nce step 1 slow")
time.sleep(0.6)
output(pandas.DataFrame({"a": [1]}))
"""),
            dict(id="fast", language="sql", inputs={"t": "slow"}, outputs=[], code="select * from t"),
        ]}}

        class Host(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                posts.append((self.headers["Authorization"], self.headers["User-Agent"], body))
                if body["action"] == "claim":
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(json.dumps(job).encode())
                elif body["action"] == "input":
                    self.send_response(200)
                    self.send_header("X-Table-Format", "csv")
                    self.end_headers()
                    self.wfile.write(b"id\n01001\n")
                else:
                    self.send_response(204)
                    self.end_headers()

        with HTTPServer(("127.0.0.1", 0), Host) as server:
            thread = Thread(target=server.serve_forever)
            thread.start()
            try:
                args = argparse.Namespace(host="http://127.0.0.1:" + str(server.server_port),
                                          notebook=["nb"], once=True, native=NATIVE)
                with patch("sys.stdout", io.StringIO()):
                    worker.serve(args, "tok")
            finally:
                server.shutdown()
                thread.join()
        self.assertTrue(all(auth == "Bearer tok" and agent == "models-notebook-worker/1" for auth, agent, _ in posts))
        bodies = [body for _, _, body in posts]
        self.assertEqual([b["action"] for b in bodies][0], "claim")
        self.assertEqual(bodies[-1]["action"], "complete")
        progress = [(b["phase"], b.get("step")) for b in bodies if b["action"] == "progress"]
        self.assertTrue(all(b["id"] == "run1" and b["lease"] == "lease1" for b in bodies[1:]))
        self.assertEqual(progress[0], ("inputs", None))
        self.assertIn(("step", "slow"), progress)
        self.assertEqual(progress[-1], ("uploading", None))
        order = ["inputs", "container", "step", "uploading"]
        self.assertEqual([p for p, _ in progress], sorted((p for p, _ in progress), key=order.index))
        steps = bodies[-1]["steps"]
        self.assertEqual(list(steps), ["slow", "fast"])
        self.assertGreaterEqual(steps["slow"], 550)
        self.assertLess(steps["fast"], 2000)
        self.assertEqual(set(bodies[-1]["outputs"]), {"slow", "fast"})

    def serve(self, replies, compute, **options):
        """Run serve() against scripted host replies until they run out."""
        posts, delays = [], []
        replies = iter(replies)

        class Client:
            def open(self, request, timeout):
                posts.append(json.loads(request.data))
                reply = next(replies, None) or Stop()
                if isinstance(reply, BaseException):
                    raise reply
                response = io.BytesIO(json.dumps(reply.get("job")).encode())
                response.status = 200 if "job" in reply else 204
                return response

        args = argparse.Namespace(**{"host": "http://h", "notebook": None, "once": False, "native": NATIVE, **options})
        wake = type("Idle", (), {"wait": lambda self: None})()
        with patch("worker.opener", Client), patch("worker.compute", compute), \
                patch("sys.stdout", io.StringIO()), patch("sys.stderr", io.StringIO()):
            try:
                worker.serve(args, "tok", wake, delays.append)
            except Stop:
                pass
        return posts, delays

    @staticmethod
    def job(notebook):
        return {"job": {"id": "run-" + notebook, "lease": "l",
                        "plan": {"notebookId": notebook, "revision": "r", "inputs": {}, "steps": []}}}

    @staticmethod
    def http_error(code):
        return urllib.error.HTTPError("http://h", code, "x", {}, io.BytesIO())

    def test_runs_every_notebook(self):
        ok = {}
        posts, _ = self.serve([self.job("a"), {"x": 1}, {"x": 1}, self.job("b"), {"x": 1}, {"x": 1}],
                              lambda *_: (ok, ok, {}))
        self.assertEqual([p["id"] for p in posts if p["action"] == "complete"], ["run-a", "run-b"])
        posts, _ = self.serve([self.job("b"), {"x": 1}], lambda *_: (ok, ok, {}), notebook=["a"])
        self.assertEqual([p["action"] for p in posts][:2], ["claim", "fail"])

    def test_waits_out_host_outages(self):
        down = urllib.error.URLError(ConnectionRefusedError(61, "Connection refused"))
        posts, delays = self.serve(
            [down, self.http_error(503), down, down, down, down,
             self.job("a"), {"x": 1}, down, {"x": 1}, {"job": None}, down, {"job": None}],
            lambda *_: ({}, {}, {}))
        # Back off while claiming, retry the finished result, then start over.
        self.assertEqual(delays, [1, 2, 4, 8, 10, 10, 1, 1])
        self.assertEqual([p["action"] for p in posts if p["action"] != "claim"], ["progress", "complete", "complete"])

    def test_survives_an_undeliverable_failure(self):
        down = urllib.error.URLError("down")

        def broken(*_):
            raise ValueError("broken")
        posts, _ = self.serve([self.job("a")] + [down] * 7 + [{"job": None}], broken)
        self.assertEqual([p["action"] for p in posts], ["claim"] + ["fail"] * 7 + ["claim", "claim"])

    def test_heartbeat_tolerates_outages_but_not_a_lost_lease(self):
        beats = []

        def compute(plan, heartbeat, host, progress, native):
            for _ in range(2):
                heartbeat()
                beats.append(1)
            return {}, {}, {}
        posts, _ = self.serve([self.job("a"), urllib.error.URLError("down"), self.http_error(409), {"job": None}], compute)
        self.assertEqual(len(beats), 1)
        self.assertEqual([p["action"] for p in posts], ["claim", "heartbeat", "heartbeat", "claim", "claim"])

    def test_stops_on_a_rejected_token(self):
        with self.assertRaisesRegex(SystemExit, "rejected this worker's token"):
            self.serve([self.http_error(401)], None)

    def test_error_text_omits_markers(self):
        plan = {"inputs": {}, "steps": [dict(id="boom", language="python", inputs={}, outputs=[],
                                             code="print('before')\nraise RuntimeError('broken')")]}
        with self.assertRaises(ValueError) as caught:
            compute(plan, lambda: None)
        text = str(caught.exception)
        self.assertIn("broken", text)
        self.assertIn("before", text)
        self.assertNotRegex(text, r"[0-9a-f]{32} (step|done)")


if __name__ == "__main__":
    unittest.main()
