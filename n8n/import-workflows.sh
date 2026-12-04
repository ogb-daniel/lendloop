#!/usr/bin/env bash
set -euo pipefail

# Imports all three exported LendLoop n8n workflows into the running local Docker container.
CONTAINER_NAME="lendloop-n8n"

echo "Importing LendLoop workflows into ${CONTAINER_NAME}..."
docker exec "${CONTAINER_NAME}" n8n import:workflow --input=/workflows/03-error-handler.json
docker exec "${CONTAINER_NAME}" n8n import:workflow --input=/workflows/01-request-notification.json
docker exec "${CONTAINER_NAME}" n8n import:workflow --input=/workflows/02-overdue-reminders.json

echo "Done. Open http://127.0.0.1:5678 to review and activate the imported workflows."
