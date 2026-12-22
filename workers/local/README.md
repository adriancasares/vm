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
to private run storage. Only the three public MEDSL election tables in the
demo are currently resolved from the local release. No local directory is
selected by notebook code. Re-run the worker after a network failure.
