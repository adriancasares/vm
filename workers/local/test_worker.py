import base64
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
import urllib.error
from pathlib import Path
import unittest
from unittest.mock import patch

from worker import compute, public_inputs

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
                self.assertIn("checks", compute(plan, None, lambda: None, host))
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
        result = compute(plan, DATA, lambda: None)
        self.assertEqual(set(result), {"features", "clusters", "checks.verified"})
        for value in result.values():
            self.assertTrue(base64.b64decode(value).startswith(b"ARROW1"))


if __name__ == "__main__":
    unittest.main()
