import base64
from pathlib import Path
import unittest

from worker import compute, public_inputs

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "pipeline/dist/demo"
EXAMPLE = ROOT / "examples/notebooks/county-clusters"


class WorkerTests(unittest.TestCase):
    def test_rejects_unlisted_input(self):
        with self.assertRaisesRegex(ValueError, "Unknown public input"):
            public_inputs({"inputs": {"file": "../../private"}}, DATA)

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
