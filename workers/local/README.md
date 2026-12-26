# Personal notebook worker

Choose native Python for trusted notebooks that fetch URLs or Docker for
offline execution. Run these commands from the repository root. The host supplies all dataset inputs.

## Native Python

Only use this mode for code and notebook editors you trust. **Code runs as
your OS user** and can read local files and credentials, change files and
access the network. This includes runs requested by authorized agents.
The worker accepts every notebook in your account unless you pass
`--notebook ID`. Repeat that option to select several notebooks. Stop
the worker with Ctrl+C when finished.

```sh
uv run --python 3.12 --with-requirements workers/local/requirements.txt workers/local/worker.py --native --host http://localhost:2700
```

Each run starts a separate Python process with a temporary working directory,
a minimal environment and a five-minute timeout. Native runs have no Docker
resource limits or network restrictions. A Python cell can use
`urllib.request.urlopen` or `pandas.read_csv` directly. The worker does
not forward the worker token in the child environment. The temporary
directory and environment are conveniences and provide no isolation.

To run the worker tests without Docker, build the county test fixture with
`pnpm --filter @models/pipeline build:demo`, then run
`uv run --python 3.12 --with-requirements workers/local/requirements.txt workers/local/test_worker.py --native`.

## Docker

Build the image and run the tests with Docker and Python 3.10+ (or uv).
The county test uses the same demo fixture as the native tests.

```sh
docker build -t models-notebook:local workers/local
uv run --python 3.12 workers/local/test_worker.py
```

```sh
uv run --python 3.12 workers/local/worker.py --host http://localhost:2700
```

## Connect either worker

Register a personal worker from any notebook, copy its one-time credential
and paste it at the command's hidden prompt. For automation use
`MODELS_WORKER_TOKEN`. Only the launch command selects native execution.
Notebook code and run requests cannot switch a Docker worker to native mode.

`uv run` installs `websockets`. The worker keeps
a WebSocket open to `/api/v1/events` and claims a run as soon as the host
announces it. Claims, progress and results still use HTTP. If the socket is
unavailable it polls every two seconds and reconnects in the background. It
reports each phase (inputs, container, each step, uploading) and sends every
step's duration with the results.

Leave the worker running. If the host restarts or the network drops, it keeps
retrying and resumes on its own. A finished result is retried for about 45
seconds. If the run's one-minute lease expires first, the host offers the run
again. The worker exits only if you stop it with Ctrl+C or the host rejects
its credential, for example after you revoke it in the browser.

Localhost and the deployed site have separate accounts. The host verifies
the owner and worker before issuing a job. The credential stays in the polling
process. In Docker mode, code runs in a fresh, non-root container with no
network, host mounts or credentials, two CPUs, 1 GiB of memory, temporary
scratch space and a five-minute timeout. Rebuild after changing compute.py.
The Docker worker requires access to the Docker daemon.

Each run starts clean. SQL aliases point to the declared Arrow inputs.
A SQL block returns one table. Python gets an `inputs` dictionary of PyArrow
tables and calls `output(dataframe)`, or `output(table, "name")` once for
each named output. The worker sends all resulting Arrow files (25 MiB of retained results per notebook)
to private run storage.

[run_local.py](run_local.py) reuses the same block execution for the
[votermodels CLI](../../packages/cli/README.md) and can read local paths. The
worker never starts it, so a plan from the host can't name a file.

## Inputs

For each input, the worker sends the run ID, lease and alias to the configured
host. This includes the public MEDSL datasets. The host checks
that the lease is current and that the owner still has access to that
specific input. The client never follows redirects. Only table bytes enter
the compute process, even when the file is private.

- `files/abc123xyzABC@1` reads an uploaded CSV or JSON file.
- `datasets/abc123xyzABC@3` reads version 3 of a published Arrow dataset.
  With `@latest`, the host pins the current version when queuing each run.
- `frozen/abc123xyzABC@1` reads a private Arrow snapshot. This can be an
  input from a fork or a retained upstream result supplied by the host for
  this job. Each alias is resolved independently under the active lease.

**Run all** materializes every table input alongside computed outputs, so
full notebook releases can include snapshots. Retained tables count toward
the 25 MiB notebook limit. Running one block uses only the inputs
it depends on. Declared domains are documentation only.

The worker preserves CSV values as strings, including leading zeroes.
Cast numeric columns explicitly in SQL. JSON must be a nonempty array of
flat records with matching keys and compatible types within each column.
CSV and JSON inputs are limited to 10 MiB each, Arrow tables to 25 MiB
each and total inputs to 32 MiB per run.

A plan can include `omit`, a list of intermediate table names such as
`["prepare.rows"]`. Steps still read those tables. The container skips
encoding and returning them. Rebuild the image and restart the client after
upgrading to support **Free up space**.

Large completion requests use `application/octet-stream` with a four-byte
big-endian JSON header length, UTF-8 completion metadata (including `sizes`
in file order) and the corresponding Arrow files concatenated in that order.
The host validates each length and the combined retained size before commit.

For cleared results the worker includes row counts and column names and types
when available. Descriptions are limited to 256 columns per table and 32 KiB
across each run. They remain in the private run history.
