#!/bin/bash
cd "$(dirname "$0")" || exit 1
if [ ! -x .deformer-venv/bin/python ]; then
  echo '先に tools/deformer/README.md のセットアップを実行してください。'
  exit 1
fi
exec .deformer-venv/bin/python tools/deformer/server.py "$@"
