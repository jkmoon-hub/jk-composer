"""HOT-Step 서버 API 로 목소리 LoRA 학습을 처음부터 끝까지 돌린다(RunPod 안에서 실행).

  python train_voice.py --src /workspace/voice/jkvoice --name jkvoice [--steps 140 --save-every 20] [--no-preview]

순서: 데이터셋 등록 → yue2-preprocess(음원 캐시·소리 코드·악보) → yue2-joint-prepare(가사 시각 끔) → yue2-joint-train(base-matched)
→ 결과 묶기(/workspace/voice/<name>_lora_<시각>.zip: 걸음별 ar·nar 어댑터, 미리듣기 음원, train.jsonl, 요약).
진행은 표준출력(nohup 로그)으로. 어디서든 실패하면 서버 응답을 그대로 찍고 멈춘다.
"""
import argparse
import glob
import json
import os
import sys
import time
import urllib.error
import urllib.request
import zipfile

BASE = "http://127.0.0.1:3011"  # RunPod 이미지는 nginx 가 3001 을 차지함
TOKEN = None


def log(*a):
    print(time.strftime("[%H:%M:%S]"), *a, flush=True)


def req(method, path, body=None, timeout=60):
    global TOKEN
    if TOKEN is None:
        TOKEN = json.load(urllib.request.urlopen(BASE + "/api/auth/auto", timeout=10))["token"]
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method,
                               headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            txt = resp.read().decode()
            return resp.status, (json.loads(txt) if txt.strip().startswith(("{", "[")) else txt)
    except urllib.error.HTTPError as e:
        txt = e.read().decode(errors="replace")
        return e.code, txt


def must(method, path, body=None, ok=(200, 201, 202)):
    code, res = req(method, path, body)
    if code not in ok:
        log(f"실패 {method} {path} → {code}: {str(res)[:3000]}")
        sys.exit(1)
    return res


def wait_job(job_id, label, every=20):
    last = ""
    while True:
        code, j = req("GET", f"/api/training/jobs/{job_id}")
        if code != 200:
            log(f"{label}: 작업 조회 실패 {code} {str(j)[:300]}")
            time.sleep(every)
            continue
        status = j.get("status")
        prog = {k: j.get(k) for k in ("progress", "stage", "message", "step", "totalSteps", "loss") if j.get(k) not in (None, "")}
        line = f"{label}: {status} {json.dumps(prog, ensure_ascii=False)[:300]}"
        if line != last:
            log(line)
            last = line
        if status in ("done", "failed", "cancelled"):
            if status != "done":
                log(f"{label} 끝남({status}): {json.dumps(j, ensure_ascii=False)[:4000]}")
                sys.exit(1)
            return j
        time.sleep(every)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--src", required=True)
    p.add_argument("--name", default="jkvoice")
    p.add_argument("--steps", type=int, default=140)
    p.add_argument("--save-every", type=int, default=20)
    p.add_argument("--no-preview", action="store_true")
    p.add_argument("--preview-lyrics", default="")
    p.add_argument("--preview-caption", default="Korean, Korean pop ballad, solo vocal, piano and strings, emotional")
    a = p.parse_args()
    t0 = time.time()

    log("== 학습 준비 상태")
    log(json.dumps(must("GET", "/api/training/capabilities"), ensure_ascii=False)[:1500])

    log("== 1) 데이터셋 등록")
    lst = must("GET", "/api/training/datasets")
    lst = lst.get("datasets", []) if isinstance(lst, dict) else lst
    existing = [d for d in lst if isinstance(d, dict) and d.get("name") == a.name]
    if existing:
        ds = existing[0]
        log("이미 있음:", ds.get("id"))
    else:
        ds = must("POST", "/api/training/datasets", {"name": a.name, "sourceDir": a.src, "recursive": False,
                                                     "customTag": a.name, "defaultLanguage": "ko"})
        log("등록 응답 키:", list(ds.keys()) if isinstance(ds, dict) else type(ds))
    if isinstance(ds, dict) and "id" not in ds and isinstance(ds.get("dataset"), dict):
        ds = ds["dataset"]
    dsid = ds["id"]
    detail = must("GET", f"/api/training/datasets/{dsid}")
    log("상세 키:", list(detail.keys()) if isinstance(detail, dict) else type(detail))
    inner = detail.get("dataset") if isinstance(detail.get("dataset"), dict) else {}
    samples = detail.get("samples") or detail.get("files") or detail.get("tracks") or inner.get("samples") or []
    detail = {**inner, **{k: v for k, v in detail.items() if k != "dataset"}}
    log(f"데이터셋 {dsid}: 곡 {len(samples)}개", json.dumps({k: detail.get(k) for k in ("slug", "customTag", "sourceDir")}, ensure_ascii=False))
    if samples:
        s0 = samples[0]
        log("첫 곡 예:", json.dumps({k: (str(v)[:120] if isinstance(v, str) else v) for k, v in s0.items()
                                    if k in ("filename", "name", "caption", "lyrics", "hasLyrics", "duration")}, ensure_ascii=False))

    log("== 2) YuE2 캐시(음원 잠재·소리 코드·악보)")
    res = must("POST", f"/api/training/datasets/{dsid}/yue2-preprocess", {"captionMode": "yue2"})
    log("응답:", json.dumps(res, ensure_ascii=False)[:800])
    wait_job(res["jobId"], "캐시")
    log(json.dumps(must("GET", f"/api/training/datasets/{dsid}/yue2"), ensure_ascii=False)[:1500])

    # joint-prepare 는 음원 잠재(preprocess)뿐 아니라 소리 코드(tokenize)·악보(sheet) 캐시도 있어야 함
    for stage, label in (("yue2-tokenize", "소리 코드"), ("yue2-sheet", "악보")):
        log(f"== 2b) {label} 캐시 ({stage})")
        res = must("POST", f"/api/training/datasets/{dsid}/{stage}", {})
        log("응답:", json.dumps({k: v for k, v in res.items() if k != "license"}, ensure_ascii=False)[:600])
        if res.get("jobId"):
            wait_job(res["jobId"], label)

    log("== 3) 학습 자료 준비(가사 시각 끔)")
    res = must("POST", f"/api/training/datasets/{dsid}/yue2-joint-prepare", {"lyricTiming": False})
    log("응답:", json.dumps(res, ensure_ascii=False)[:800])
    manifest = res["manifest"]
    wait_job(res["jobId"], "준비")

    log("== 4) 학습")
    body = {"trainingMethod": "aitk", "method": "base-matched", "dataset": manifest, "steps": a.steps,
            "saveEvery": a.save_every, "seed": 42, "lyricTiming": False}
    if not a.no_preview:
        pv = {"enabled": True, "seconds": 150, "takes": 1, "caption": a.preview_caption}
        if a.preview_lyrics and os.path.exists(a.preview_lyrics):
            pv["lyrics"] = open(a.preview_lyrics, encoding="utf-8").read()
        body["preview"] = pv
    code, res = req("POST", f"/api/training/datasets/{dsid}/yue2-joint-train", body)
    if code not in (200, 201, 202) and "preview" in body:
        log(f"미리듣기 포함 시작 실패 {code}: {str(res)[:1500]} → 미리듣기 없이 다시")
        body.pop("preview")
        code, res = req("POST", f"/api/training/datasets/{dsid}/yue2-joint-train", body)
    if code not in (200, 201, 202):
        log(f"학습 시작 실패 {code}: {str(res)[:3000]}")
        sys.exit(1)
    log("응답:", json.dumps(res, ensure_ascii=False)[:800])
    wait_job(res["jobId"], "학습", every=30)

    log("== 5) 결과 묶기")
    runs = must("GET", f"/api/training/datasets/{dsid}/yue2-joint-runs")
    json.dump(runs, open("/workspace/voice/runs.json", "w"), ensure_ascii=False, indent=1)
    run_list = runs.get("runs", runs) if isinstance(runs, dict) else runs
    out_dirs = sorted({r.get("output") or r.get("outputDir") or r.get("dir") for r in run_list if isinstance(r, dict)} - {None})
    if not out_dirs:
        out_dirs = sorted(glob.glob(f"/workspace/hotstep/**/*{a.name}*", recursive=True), key=os.path.getmtime)[-1:]
    log("결과 폴더:", out_dirs)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    zpath = f"/workspace/voice/{a.name}_lora_{stamp}.zip"
    n = 0
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_STORED) as z:
        for d in out_dirs:
            for f in glob.glob(os.path.join(d, "**", "*"), recursive=True):
                base = os.path.basename(f)
                if not os.path.isfile(f) or base == "optimizer.resume" or base == "adapter.safetensors":
                    continue
                if f.endswith((".safetensors", ".json", ".jsonl", ".log", ".flac", ".mp3", ".wav", ".abc", ".txt")):
                    z.write(f, os.path.relpath(f, os.path.dirname(d)))
                    n += 1
        z.write("/workspace/voice/runs.json", "runs.json")
    log(f"묶음 {zpath} ({os.path.getsize(zpath):,} 바이트, 파일 {n}개), 총 {time.time() - t0:.0f}초")
    print("RESULT_ZIP", zpath, flush=True)


if __name__ == "__main__":
    main()
