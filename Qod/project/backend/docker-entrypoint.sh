#!/bin/sh
set -e

if [ -z "${DJANGO_SECRET_KEY:-}" ]; then
  echo "ERROR: DJANGO_SECRET_KEY is empty. Put variables in Environment Variables (not Build Args), click Save, then Deploy." >&2
  exit 1
fi

echo "Waiting for PostgreSQL at ${POSTGRES_HOST:-db}:${POSTGRES_PORT:-5432} (db=${POSTGRES_DB:-season_cake_erp}, user=${POSTGRES_USER:-postgres})..."
python - <<'EOF'
import os
import sys
import time
import psycopg

host = os.environ.get("POSTGRES_HOST", "db")
port = int(os.environ.get("POSTGRES_PORT", "5432"))
user = os.environ.get("POSTGRES_USER", "postgres")
password = os.environ.get("POSTGRES_PASSWORD", "")
dbname = os.environ.get("POSTGRES_DB", "season_cake_erp")

for attempt in range(1, 16):
    try:
        with psycopg.connect(
            host=host,
            port=port,
            user=user,
            password=password,
            dbname=dbname,
            connect_timeout=3,
        ):
            print("PostgreSQL connection established.")
            break
    except Exception as exc:
        print(f"Attempt {attempt}/15 failed: {exc}", file=sys.stderr, flush=True)
        if attempt == 15:
            print("Exiting due to PostgreSQL connection failure.", file=sys.stderr, flush=True)
            sys.exit(1)
        time.sleep(2)
EOF

echo "Applying database migrations..."
python manage.py migrate --noinput

exec gunicorn config.wsgi:application \
  --bind 0.0.0.0:8000 \
  --workers "${GUNICORN_WORKERS:-2}" \
  --threads "${GUNICORN_THREADS:-2}" \
  --timeout "${GUNICORN_TIMEOUT:-60}" \
  --access-logfile - \
  --error-logfile -
