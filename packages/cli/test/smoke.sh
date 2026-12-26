#!/usr/bin/env bash
# Run a compiled models binary from an empty folder, the way an installed copy runs.
# Usage: test/smoke.sh path/to/models. Needs uv and network access.
set -euo pipefail
models=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
expected=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$(dirname "$0")/../package.json")
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cd "$dir"

[ "$("$models" --version)" = "$expected" ]
cat > smoke.notebook.md <<'EOF'
# Smoke

```sql id="nums"
select 1 as a union all select 2
```

```python id="total" inputs=["nums"]
output([{"rows": inputs["nums"].num_rows}])
```
EOF
# Use separate settings, but keep uv's downloads.
UV_CACHE_DIR=$(uv cache dir) UV_PYTHON_INSTALL_DIR=$(uv python dir)
export UV_CACHE_DIR UV_PYTHON_INSTALL_DIR HOME="$dir"
if "$models" run smoke.notebook.md --json > untrusted.json; then exit 1; fi
grep -q '"code":"untrusted"' untrusted.json
"$models" run smoke.notebook.md --verify --trust
"$models" trust
result=$("$models" run smoke.notebook.md --json)
grep -q '"sample":\[{"rows":2}\]' <<< "$result"
review=$("$models" publish smoke.notebook.md --dry-run)
grep -q 'total.arrow' <<< "$review"
echo "models $expected works outside the repository"
