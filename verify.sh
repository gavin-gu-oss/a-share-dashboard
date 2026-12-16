#!/usr/bin/env bash
# 校验文件是否与 manifest.json 记录的 sha256 一致（需要 sha256sum 与 python3）
set -euo pipefail
cd "$(dirname "$0")"
python3 -I - <<'PY'
import hashlib, json, sys
m = json.load(open("manifest.json"))
bad = 0
for f in m["files"]:
    h = hashlib.sha256(open(f["path"], "rb").read()).hexdigest()
    ok = h == f["sha256"]
    print(("OK   " if ok else "FAIL ") + f["path"])
    bad += not ok
sys.exit(1 if bad else 0)
PY
