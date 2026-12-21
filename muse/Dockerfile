FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir 'psycopg[binary]>=3.2,<4' 'uvicorn>=0.35,<1' 'starlette>=0.47,<2'
COPY server.py .
USER 65532:65532
CMD ["uvicorn","server:app","--host","0.0.0.0","--port","8080","--no-access-log"]
