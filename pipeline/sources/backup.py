"""Download pinned source files, falling back to our private copy.

The `models-raw` R2 bucket names each object by the SHA-256 of its contents.
Reading it needs a Wrangler login for the account in apps/web/wrangler.jsonc.
Run `python3 backup.py <sha256> <file>` to restore one file.
"""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile

BUCKET = "models-raw"
ROOT = Path(__file__).resolve().parents[2]


def matches(data, digest):
    return hashlib.sha256(data).hexdigest() == digest


def restore(digest):
    with tempfile.TemporaryDirectory(prefix="models-raw-") as scratch:
        file = Path(scratch) / digest
        result = subprocess.run(
            ["pnpm", "--filter", "web", "exec", "wrangler", "r2", "object", "get", f"{BUCKET}/{digest}",
             "--file", str(file), "--remote", "--profile", "personal"],
            cwd=ROOT, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=180)
        if result.returncode or not file.exists():
            raise ValueError(f"No backup of {digest}: {(result.stderr or result.stdout).strip()[-500:]}")
        data = file.read_bytes()
    if not matches(data, digest):
        raise ValueError(f"The backup of {digest} is damaged")
    return data


def download(url, digest, timeout, retries, convert=lambda data: data):
    """Return the exact bytes that were pinned. A changed source never replaces them."""
    try:
        data = convert(subprocess.check_output(
            ["curl", "-fsSL", "--retry", str(retries), "--max-time", str(timeout), url]))
        if matches(data, digest):
            return data
        problem = "Source changed"
    except (subprocess.CalledProcessError, ValueError) as error:
        problem = f"Source unavailable ({error})"
    print(f"{problem}: {url}\n  Using the backup of {digest}", file=sys.stderr)
    try:
        return restore(digest)
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        raise ValueError(f"{problem}: {url}. {error}") from error


if __name__ == "__main__":
    Path(sys.argv[2]).write_bytes(restore(sys.argv[1]))
