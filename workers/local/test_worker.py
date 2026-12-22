import argparse
import base64
import builtins
import io
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import tempfile
from threading import Thread
import urllib.error
from pathlib import Path
import unittest
from unittest.mock import patch

import worker
from worker import Markers, Progress, StaleRun, Wake, compute, public_inputs

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "pipeline/dist/demo"
EXAMPLE = ROOT / "examples/notebooks/county-clusters"


class WorkerTests(unittest.TestCase):
    def test_rejects_unlisted_input(self):
        with self.assertRaisesRegex(ValueError, "Unknown public input"):
            public_inputs({"inputs": {"file": "../../private"}}, DATA)

    def test_public_files(self):
        requests = []
        agents = set()

        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):
                requests.append((self.path, self.headers.get("Authorization")))
                agents.add(self.headers.get("User-Agent"))
                if self.path.endswith("redirect0012"):
                    self.send_response(302)
                    self.send_header("Location", "/private")
                    self.end_headers()
                    return
                self.send_response(200)
                fmt = "csv" if self.path.endswith("csv000000001") else "json"
                self.send_header("X-Table-Format", fmt)
                self.end_headers()
                if fmt == "csv":
                    self.wfile.write(b"id,votes\r\n01001,42\r\n")
                elif self.path.endswith("nested000001"):
                    self.wfile.write(b'[{"id":["01001"]}]')
                else:
                    self.wfile.write(b'[{"id":"01001", "active":true,"value":null}]')

        with HTTPServer(("127.0.0.1", 0), Fixture) as server:
            thread = Thread(target=server.serve_forever)
            thread.start()
            host = "http://127.0.0.1:" + str(server.server_port)
            try:
                plan = {"inputs": {"votes": "files/csv000000001@1", "meta": "files/json00000001@1"}, "steps": [
                    dict(id="checks", language="python", inputs={"a": "votes", "b": "meta"}, outputs=[], code="""
assert inputs['a'].to_pylist() == [{"id":"01001","votes":"42"}]
assert inputs['b'].to_pylist() == [{"id":"01001","active":True,"value":None}]
output(inputs['a'])
""")]}
                self.assertIn("checks", compute(plan, None, lambda: None, host)[0])
                self.assertEqual(requests, [("/api/v1/inputs/csv000000001", None), ("/api/v1/inputs/json00000001", None)])
                with patch("worker.MAX_INPUT", 8), self.assertRaisesRegex(ValueError, "exceed"):
                    public_inputs(plan, None, host)
                with self.assertRaisesRegex(ValueError, "flat JSON"):
                    compute({"inputs": {"table": "files/nested000001@1"}, "steps": []}, None, lambda: None, host)
                with self.assertRaises(urllib.error.HTTPError):
                    public_inputs({"inputs": {"file": "files/redirect0012@1"}}, None, host)
                self.assertEqual(requests[-1], ("/api/v1/inputs/redirect0012", None))
                # Cloudflare rejects urllib's default User-Agent (error 1010).
                self.assertEqual(agents, {"models-notebook-worker/1"})
            finally:
                server.shutdown()
                thread.join()

    def test_county_clusters(self):
        refs = {f"votes{year}": f"models/president-20{year}-county@medsl-v20" for year in (16, 20, 24)}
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
        result, steps = compute(plan, DATA, lambda: None)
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
        job = {"id": "run1", "lease": "lease1", "plan": {"notebookId": "nb", "revision": "r1", "inputs": {}, "steps": [
            dict(id="slow", language="python", inputs={}, outputs=[], code="""
import time, pandas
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
                else:
                    self.send_response(204)
                    self.end_headers()

        with HTTPServer(("127.0.0.1", 0), Host) as server:
            thread = Thread(target=server.serve_forever)
            thread.start()
            try:
                args = argparse.Namespace(host="http://127.0.0.1:" + str(server.server_port),
                                          notebook="nb", data=DATA, once=True)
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

    def test_error_text_omits_markers(self):
        plan = {"inputs": {}, "steps": [dict(id="boom", language="python", inputs={}, outputs=[],
                                             code="print('before')\nraise RuntimeError('broken')")]}
        with self.assertRaises(ValueError) as caught:
            compute(plan, None, lambda: None)
        text = str(caught.exception)
        self.assertIn("broken", text)
        self.assertIn("before", text)
        self.assertNotRegex(text, r"[0-9a-f]{32} (step|done)")


if __name__ == "__main__":
    unittest.main()
