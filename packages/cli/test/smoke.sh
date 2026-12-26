#!/usr/bin/env bash
# Run a compiled votermodels binary from an empty folder, the way an installed copy runs.
# Usage: test/smoke.sh path/to/votermodels. Needs uv and network access.
set -euo pipefail
cli=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
expected=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$(dirname "$0")/../package.json")
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cd "$dir"

[ "$("$cli" --version)" = "$expected" ]
cat > smoke.notebook.md <<'EOF'
# Smoke

```sql id="nums"
select 1 as a union all select 2
```

```python id="total" inputs=["nums"]
output([{"rows": inputs["nums"].num_rows}])
```
EOF
"$cli" run smoke.notebook.md --verify
result=$("$cli" run smoke.notebook.md --json)
grep -q '"sample":\[{"rows":2}\]' <<< "$result"
review=$("$cli" publish smoke.notebook.md --dry-run)
grep -q 'total.arrow' <<< "$review"
echo "votermodels $expected works outside the repository"
