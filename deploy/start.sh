#!/usr/bin/env bash
# Starts the backend (private, 127.0.0.1:8000) and the website (public, $PORT).
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is not set. Add your Neon connection string as a Space secret." >&2
  exit 1
fi

JWT_SECRET_VALUE="${SMARTFACE_JWT_SECRET:-}"
if [ "${#JWT_SECRET_VALUE}" -lt 32 ]; then
  echo "WARNING: SMARTFACE_JWT_SECRET is not set; using a temporary one (everyone is signed out on restart)." >&2
  export SMARTFACE_JWT_SECRET="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
fi

cd /app/backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 \
  --proxy-headers --forwarded-allow-ips 127.0.0.1 &

cd /app/frontend
HOSTNAME=0.0.0.0 node server.js &

# Stop the container if either process exits, so the host restarts it.
wait -n
exit $?
