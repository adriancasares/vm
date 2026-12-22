# Personal notebook worker

From the repository root with Docker and Python 3.10+ (or uv), build the
public election release and the isolated compute image once.

```sh
pnpm --filter @models/pipeline build:demo
docker build -t models-notebook:local workers/local
uv run --python 3.12 workers/local/test_worker.py
```

Register a personal worker in the notebook and copy its one-time credential.
Run this command in a terminal, replacing ID with the notebook ID, and paste
the credential at the hidden prompt. For automation use MODELS_WORKER_TOKEN.

```sh
uv run --python 3.12 workers/local/worker.py --host http://localhost:2700 --notebook ID
```

`uv run` installs the worker's one dependency, `websockets`. The worker keeps
a WebSocket open to `/api/v1/events` and claims a run as soon as the host
announces it. Claims, progress and results still use HTTP. If the socket is
unavailable it polls every two seconds and reconnects in the background. It
reports each phase (inputs, container, each step, uploading) and sends every
step's duration with the results.

Use a different worker registration for each active notebook. Stop with Ctrl+C
and revoke the worker in the browser when finished. Only authorize a trusted
notebook. This command accepts future runs of that notebook until stopped.
Jobs for other notebook IDs on this device are rejected. The host verifies
the owner and worker before issuing a job. The credential stays in the polling
process. Notebook code runs in a fresh, non-root Docker container with no
network, host mounts or credentials, two CPUs, 1 GiB of memory, temporary
scratch space and a five-minute timeout. Rebuild after changing compute.py.
The client needs the Docker daemon, and anyone controlling it is trusted.

Each run starts clean. SQL aliases point to the declared Arrow inputs.
A SQL block returns one table. Python gets an `inputs` dictionary of PyArrow
tables and calls `output(dataframe)`, or `output(table, "name")` once for
each named output. The worker sends all resulting Arrow files (10 MiB total)
to private run storage. Re-run the worker after a network failure.

## Inputs

The three public MEDSL presidential tables come from the local demo release.
Notebook code cannot select a directory. For a public uploaded table, use
`votes = "files/abc123xyzABC@1"` in the notebook's `[inputs]` section, with
the upload's ID. Each ID has a single version. The worker downloads it from
the configured host without credentials or redirects on each run. Making
the upload private stops new reads. Input-only notebooks using public
uploads can skip the local demo build.

The container preserves CSV values as strings, including leading zeroes.
Cast numeric columns explicitly in SQL. JSON must be a nonempty array of
flat records with matching keys and compatible types within each column.
Each input is limited to 10 MiB and the total to 32 MiB per run.
