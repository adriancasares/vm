# Personal notebook worker

From the repository root with Docker and Python 3.10+ (or uv), build the
public election release and the isolated compute image once.

```sh
pnpm --filter @models/pipeline build:demo
docker build -t models-notebook:local workers/local
uv run --python 3.12 workers/local/test_worker.py
```

Register a personal worker from any notebook and copy its one-time credential.
Run this command in a terminal and paste the credential at the hidden prompt.
For automation use MODELS_WORKER_TOKEN. One worker serves every notebook in
your account on that host.

```sh
uv run --python 3.12 workers/local/worker.py --host http://localhost:2700
```

`uv run` installs the worker's one dependency, `websockets`. The worker keeps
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

The worker accepts runs you or your authorized agents request for any notebook
in your account, so only run notebooks you trust. To limit it to one, add
`--notebook ID`; runs for other notebooks then fail. Localhost and the deployed
site have separate accounts, so each needs its own worker. The host verifies
the owner and worker before issuing a job. The credential stays in the polling
process. Notebook code runs in a fresh, non-root Docker container with no
network, host mounts or credentials, two CPUs, 1 GiB of memory, temporary
scratch space and a five-minute timeout. Rebuild after changing compute.py.
The client needs the Docker daemon, and anyone controlling it is trusted.

Each run starts clean. SQL aliases point to the declared Arrow inputs.
A SQL block returns one table. Python gets an `inputs` dictionary of PyArrow
tables and calls `output(dataframe)`, or `output(table, "name")` once for
each named output. The worker sends all resulting Arrow files (25 MiB of retained results per notebook)
to private run storage.

## Inputs

The three public MEDSL presidential tables come from the local demo release.
Notebook code cannot select a directory. For all other inputs the worker
sends the run ID, lease and alias to the configured host. The host checks
that the lease is current and that the owner still has access to that
specific input. The client never follows redirects. Only table bytes enter
the container, even when the file is private.

- `files/abc123xyzABC@1` reads an uploaded CSV or JSON file.
- `datasets/abc123xyzABC@3` reads version 3 of a published Arrow dataset.
  With `@latest`, the host pins the current version when queuing each run.
- `frozen/abc123xyzABC@1` reads a private Arrow snapshot from a fork.

**Run all** materializes every table input alongside computed outputs, so
full notebook releases can include snapshots. Retained tables count toward
the 25 MiB notebook limit. Running one block uses only the inputs
it depends on. Declared domains are documentation only.

The container preserves CSV values as strings, including leading zeroes.
Cast numeric columns explicitly in SQL. JSON must be a nonempty array of
flat records with matching keys and compatible types within each column.
CSV and JSON inputs are limited to 10 MiB each, Arrow tables to 25 MiB
each and total inputs to 32 MiB per run.

A plan can include `omit`, a list of intermediate table names such as
`["prepare.rows"]`. Steps still read those tables. The container skips
encoding and returning them. Rebuild the image and restart the client after
upgrading to support **Clear intermediates**.

Large completion requests use `application/octet-stream` with a four-byte
big-endian JSON header length, UTF-8 completion metadata (including `sizes`
in file order) and the corresponding Arrow files concatenated in that order.
The host validates each length and the combined retained size before commit.

For cleared results the worker includes row counts and column names and types
when available. Descriptions are limited to 256 columns per table and 32 KiB
across each run. They remain in the private run history.
