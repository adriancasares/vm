FROM python:3.12-slim
RUN pip install --no-cache-dir duckdb==2.0.1 pandas==3.1.2 pyarrow==27.0.0 scikit-learn==1.10.0
ENV HOME=/tmp OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
COPY compute.py /opt/compute.py
WORKDIR /tmp
USER 65534:65534
ENTRYPOINT ["python", "-I", "/opt/compute.py"]
