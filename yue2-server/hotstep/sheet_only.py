"""HOT-Step 으로 음원 하나의 악보(YuE2 ABC)만 뽑는다. train_voice.py 의 API 도구를 다시 쓴다.

  python sheet_only.py --src /workspace/lw_sheet --name lovewins
결과: /workspace/sheet_out/ 에 새로 생긴 악보 후보(.abc, sheet 가 들어간 파일) 복사
"""
import argparse
import glob
import json
import os
import shutil
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train_voice import log, must, wait_job  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--src", required=True)
ap.add_argument("--name", default="lovewins")
a = ap.parse_args()
t0 = time.time()
ds = must("POST", "/api/training/datasets", {"name": a.name, "sourceDir": a.src, "recursive": False, "customTag": a.name, "defaultLanguage": "ko"})
ds = ds["dataset"] if isinstance(ds.get("dataset"), dict) else ds
dsid = ds["id"]
log("데이터셋", dsid)
for stage, body in (("yue2-preprocess", {"captionMode": "yue2"}), ("yue2-tokenize", {}), ("yue2-sheet", {})):
    res = must("POST", f"/api/training/datasets/{dsid}/{stage}", body)
    log(stage, json.dumps({k: v for k, v in res.items() if k != "license"}, ensure_ascii=False)[:400])
    if res.get("jobId"):
        wait_job(res["jobId"], stage, every=10)
log(json.dumps(must("GET", f"/api/training/datasets/{dsid}/yue2"), ensure_ascii=False)[:3000])
out = "/workspace/sheet_out"
os.makedirs(out, exist_ok=True)
n = 0
for f in glob.glob("/workspace/**/*", recursive=True):
    try:
        if not os.path.isfile(f) or os.path.getmtime(f) < t0 or f.startswith(out) or "/node_modules/" in f:
            continue
        if ("sheet" in f.lower() or f.endswith(".abc")) and os.path.getsize(f) < 5_000_000:
            shutil.copy(f, os.path.join(out, f.strip("/").replace("/", "__")))
            n += 1
    except OSError:
        pass
log(f"악보 후보 {n}개 -> {out}")
print("SHEET_DONE", flush=True)
