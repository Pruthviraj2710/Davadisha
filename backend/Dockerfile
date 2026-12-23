# syntax=docker/dockerfile:1

FROM python:3.13.7-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOME=/app

WORKDIR /app

# Install Tesseract OCR binary + English traineddata required by pytesseract (--psm 6)
# along with root CA bundle for TLS verification against managed PostgreSQL.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        tesseract-ocr \
        tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

# Install production runtime dependencies only (excludes pytest/httpx/dev tools)
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy runtime backend application source (migrations, raw data, tests, and .env excluded)
COPY app ./app

# Create dedicated unprivileged system user and run with non-root ownership
RUN groupadd --system --gid 10001 appgroup \
    && useradd --system --uid 10001 --gid appgroup --home-dir /app --shell /usr/sbin/nologin appuser \
    && chown -R appuser:appgroup /app

USER appuser

EXPOSE 10000

# Single Uvicorn worker conserves 512 MB RAM and preserves in-memory rate-limit state.
# Trust only private/CGNAT reverse-proxy CIDRs by default so arbitrary X-Forwarded-For headers cannot spoof client IPs.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-10000}\" --workers 1 --proxy-headers --forwarded-allow-ips \"${FORWARDED_ALLOW_IPS:-127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10}\""]
