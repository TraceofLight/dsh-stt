#!/bin/sh
# Build the sidecar virtualenv on a fresh machine (uv required).
set -e
cd "$(dirname "$0")"
uv venv .venv
uv pip install --python .venv/bin/python -r requirements.txt