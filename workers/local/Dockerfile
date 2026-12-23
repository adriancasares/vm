FROM python:3.12-slim
COPY requirements.txt /opt/requirements.txt
RUN pip install --no-cache-dir -r /opt/requirements.txt
ENV HOME=/tmp OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
COPY compute.py /opt/compute.py
WORKDIR /tmp
USER 65534:65534
ENTRYPOINT ["python", "-I", "/opt/compute.py"]
