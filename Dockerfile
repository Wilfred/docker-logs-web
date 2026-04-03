FROM python:3.12-slim

WORKDIR /app

# Install dependencies first for better layer caching
COPY pyproject.toml .
RUN pip install --no-cache-dir .  2>/dev/null || true

# Copy source and install the package
COPY src/ src/
RUN pip install --no-cache-dir .

# Persistent log storage
VOLUME /data/logs

EXPOSE 8080

ENV HOST=0.0.0.0
ENV PORT=8080
ENV LOG_DIR=/data/logs

CMD ["docker-logs-web"]
