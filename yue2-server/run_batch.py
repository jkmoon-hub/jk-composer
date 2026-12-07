#!/usr/bin/env python3
"""YuE2 일괄 생성 — queue 폴더의 request.json 들을 차례로 만들어 결과를 out 폴더에 쌓는다.

  python yue2-server/run_batch.py                       # /workspace/queue → /workspace/yue2-out
  python yue2-server/run_batch.py --only noarr          # 경로에 'noarr' 가 들어간 요청만
  python yue2-server/run_batch.py --skip-done           # 이미 성공한 요청은 건너뜀 (중간에 끊겼을 때 이어서)
  python yue2-server/run_batch.py --dry-run             # GPU/YuE2 없이 흐름만 시험(가짜 결과)

입력 구조:  queue/<곡>/<편곡>/request.json  ({style, lyrics, cot, seed, abc, cfg_scale, id}
            + 선택: harmony {strength, section_strength, outside_bonus, follow_lyrics, progressions …}
                    adapters [{id 또는 file, scales: {ar, nar}}]   ← YuE2 Studio 와 같은 칸, yue2_ext.py 참고)
출력 구조:  out/<곡>/<편곡>/  audio.flac, score.abc, result.json, plan.json …(YuE2가 저장) + status.json, run.log
특징
  - 모델은 한 번만 올려서 모든 곡에 재사용한다 (곡마다 다시 올리는 시간 절약).
  - 곡 하나가 실패해도(메모리 부족 등) 오류를 기록하고 다음 곡으로 넘어간다.
  - 끝나면 out/summary.json·summary.txt 에 성공/실패/경고를 정리한다.
종료 코드: 0 전부 성공 · 2 일부 실패 · 3 YuE2 를 못 불러옴(설치 필요) · 4 요청 없음
"""
import argparse
import json
import re
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import yue2_ext  # noqa: E402  (하모니 + LoRA)

VALID_COT = ("full", "melody", "off")

# 윈도우 콘솔(cp949)에서도 ✔ ⚠ 같은 기호와 한글이 깨지거나 멈추지 않게 출력을 UTF-8 로 맞춘다
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


class Tee:
    """화면과 파일에 같이 쓴다 (YuE2 진행 표시를 곡별 run.log 에 남기기 위해)."""

    def __init__(self, *streams):
        self.streams = streams

    def write(self, s):
        for st in self.streams:
            try:
                st.write(s)
                st.flush()
            except Exception:
                pass
        return len(s)

    def flush(self):
        for st in self.streams:
            try:
                st.flush()
            except Exception:
                pass

    def isatty(self):
        return False


# ───────────────────────── 가짜 파이프라인 (--dry-run 시험용)
class FakeSong:
    def __init__(self, kw):
        self.kw = kw

    def save(self, path):
        Path(path).write_bytes(b"fLaC" + b"\0" * 2048)

    def save_artifacts(self, d):
        d = Path(d)
        d.mkdir(parents=True, exist_ok=True)
        (d / "audio.flac").write_bytes(b"fLaC" + b"\0" * 2048)
        (d / "request.json").write_text(json.dumps({k: v for k, v in self.kw.items()}, ensure_ascii=False, indent=2), encoding="utf-8")
        if self.kw.get("abc"):
            (d / "score.abc").write_text(self.kw["abc"], encoding="utf-8")
        trunc = "TRUNC" in self.kw["style"]
        (d / "result.json").write_text(json.dumps({"status": "complete", "audio_seconds": 12.3, "sample_rate": 48000,
                                                   "truncated": {"abc": False, "semantic": trunc}, "timing": {"e2e_seconds": 0.2}}), encoding="utf-8")


class FakePipe:
    def __call__(self, **kw):
        time.sleep(0.2)
        if "FAIL" in kw["style"]:
            raise RuntimeError("모의 실패 (스타일에 FAIL 이 있어서 일부러 실패시킴)")
        print("[FakeYuE2] 가짜 생성 중 …", flush=True)
        return FakeSong(kw)

    def close(self):
        pass


def make_pipe(args):
    if args.dry_run:
        return FakePipe()
    try:
        from yue2 import YuE2Pipeline
    except ImportError as e:
        print("❌ YuE2 를 불러올 수 없어요:", e, "\n   먼저 bash yue2-server/setup.sh 를 실행하세요.", file=sys.stderr)
        sys.exit(3)
    pipe = YuE2Pipeline.from_pretrained(args.model, device=args.device)
    yue2_ext.install_harmony(pipe)
    yue2_ext.install_adapters(pipe)
    return pipe


# ───────────────────────── 요청 읽기·검증
def find_jobs(queue: Path, only):
    jobs = []
    for req in sorted(queue.rglob("request.json")):
        rel = req.parent.relative_to(queue)
        if only and not any(o in rel.as_posix() for o in only):
            continue
        jobs.append((rel, req))
    return jobs


def load_request(path: Path):
    d = json.loads(path.read_text(encoding="utf-8"))
    for k in ("style", "lyrics"):
        if not isinstance(d.get(k), str):
            raise ValueError(f"request.json 에 '{k}' 문자열이 없어요")
    cot = d.get("cot") or "full"
    if cot not in VALID_COT:
        raise ValueError(f"cot 는 {VALID_COT} 중 하나여야 해요 (받은 값: {cot!r})")
    kw = {"style": d["style"], "lyrics": d["lyrics"], "cot": cot}
    if d.get("seed") is not None:
        kw["seed"] = int(d["seed"])
    if d.get("abc"):
        kw["abc"] = d["abc"]
    if d.get("cfg_scale") is not None:
        kw["cfg_scale"] = float(d["cfg_scale"])
    ext = {"harmony": None, "adapters": []}
    if d.get("harmony"):
        ext["harmony"] = yue2_ext.HarmonyConfig(d["harmony"], d["lyrics"])     # 범위 검사 포함
    ads = d.get("adapters") or d.get("lora") or []
    if isinstance(ads, dict):
        ads = [ads]
    if d.get("voice"):                       # 우리가 학습한 목소리 이름 → 보조 디코더 + 음색 + 작곡 LoRA (voices.json)
        v = d["voice"]
        ads = yue2_ext.voice_adapters(v if isinstance(v, str) else v.get("name"),
                                      **({} if isinstance(v, str) else {k: v[k] for k in ("ar", "nar") if k in v})) + list(ads)
    for a in ads:
        if not isinstance(a, dict) or not (a.get("id") or a.get("file") or a.get("url")):
            raise ValueError(f"adapters 항목이 올바르지 않아요: {a!r}")
    ext["adapters"] = ads
    return kw, ext


def score_sections(path: Path):
    """score.abc 의 '% 구간' 순서 (연달아 같은 이름은 하나로)"""
    if not path.exists():
        return None
    out = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        m = re.match(r"^%\s*([A-Za-z][A-Za-z0-9_\- ]*?)\s*$", line)
        if m and not line.startswith("%%"):
            name = m.group(1).lower()
            if not out or out[-1] != name:
                out.append(name)
    return out


def free_gpu():
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass


def gpu_reset_peak():
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
    except Exception:
        pass


def gpu_peak_gb():
    try:
        import torch
        if torch.cuda.is_available():
            return round(torch.cuda.max_memory_allocated() / 1073741824, 2)
    except Exception:
        pass
    return None


# ───────────────────────── 한 곡 만들기
def run_job(pipe, rel: Path, req: Path, out_root: Path, skip_done: bool):
    out = out_root / rel
    status_path = out / "status.json"
    if skip_done and status_path.exists():
        try:
            old = json.loads(status_path.read_text(encoding="utf-8"))
            if old.get("status") == "ok":
                old["skipped"] = True
                return old
        except Exception:
            pass
    out.mkdir(parents=True, exist_ok=True)
    rec = {"job": rel.as_posix(), "status": "failed", "seconds": 0.0}
    log = open(out / "run.log", "w", encoding="utf-8")
    old_out, old_err = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = Tee(old_out, log), Tee(old_err, log)
    t0 = time.time()
    gpu_reset_peak()
    try:
        kw, ext = load_request(req)
        rec["seed"] = kw.get("seed")
        if ext["harmony"] is not None:
            rec["harmony"] = ext["harmony"].to_dict()
        if ext["adapters"]:
            rec["adapters"] = ext["adapters"]
        yue2_ext.set_harmony(ext["harmony"])
        if hasattr(pipe, "_jk_wanted"):
            pipe._jk_wanted = ext["adapters"]
        rec["cot"] = kw["cot"]
        rec["has_abc"] = "abc" in kw
        (out / "request.json").write_text(req.read_text(encoding="utf-8"), encoding="utf-8")   # 어떤 요청이었는지 함께 보관
        (out / "job_request.json").write_text(req.read_text(encoding="utf-8"), encoding="utf-8")  # YuE2 가 request.json 을 덮어써도 하모니·LoRA 칸이 남게
        song = pipe(**kw)
        song.save_artifacts(str(out))
        if not (out / "audio.flac").exists():
            song.save(str(out / "audio.flac"))
        result = {}
        rp = out / "result.json"
        if rp.exists():
            result = json.loads(rp.read_text(encoding="utf-8"))
        warns = []
        if result.get("status") not in (None, "complete"):
            warns.append(f"result.status = {result.get('status')}")
        trunc = result.get("truncated") or {}
        for k, v in trunc.items():
            if v:
                warns.append(f"{k} 가 너무 길어 잘렸어요 (truncated)")
        # 구간 점검: 가사의 구간 순서 vs 악보에 쓴 구간 순서
        expected = yue2_ext.section_labels(kw["lyrics"])
        written = score_sections(out / "score.abc")
        if written is not None:
            exp_c = [x for i, x in enumerate(expected) if i == 0 or expected[i - 1] != x]
            missing, j = [], 0
            for name in exp_c:                    # 순서를 지키며 빠진 구간 찾기
                k = j
                while k < len(written) and written[k] != name:
                    k += 1
                if k < len(written):
                    j = k + 1
                else:
                    missing.append(name)
            rec["sections"] = {"expected": exp_c, "written": written, "missing": missing}
            if missing:
                warns.append("악보에 빠진 가사 구간: " + ", ".join(missing))
        hr = yue2_ext.harmony_report()
        if ext["harmony"] is not None and hr:
            rec["harmony_report"] = hr
        if ext["adapters"]:
            rec["adapters_report"] = yue2_ext.ADAPTERS.report
        rec["backend"] = getattr(pipe, "backend", None)
        rec.update(status="ok", audio_seconds=result.get("audio_seconds"), warnings=warns)
    except KeyboardInterrupt:
        rec.update(status="interrupted", error="중단됨")
        raise
    except Exception as e:  # 곡 하나의 실패가 전체를 멈추지 않게
        rec.update(error=f"{type(e).__name__}: {e}", traceback="".join(traceback.format_exc().splitlines(True)[-12:]))
        print("❌ 실패:", rec["error"], file=sys.stderr)
    finally:
        rec["seconds"] = round(time.time() - t0, 1)
        rec["gpu_peak_gb"] = gpu_peak_gb()
        sys.stdout, sys.stderr = old_out, old_err
        log.close()
        status_path.write_text(json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8")
        free_gpu()
    return rec


def main():
    ap = argparse.ArgumentParser(description="YuE2 일괄 생성", formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    ap.add_argument("--queue", default="/workspace/queue")
    ap.add_argument("--out", default="/workspace/yue2-out")
    ap.add_argument("--only", action="append", help="경로에 이 글자가 들어간 요청만 (여러 번 가능)")
    ap.add_argument("--skip-done", action="store_true")
    ap.add_argument("--dry-run", action="store_true", help="YuE2 없이 가짜 결과로 흐름만 시험")
    ap.add_argument("--model", default="m-a-p/YuE2-3B")
    ap.add_argument("--device", default="cuda")
    args = ap.parse_args()

    queue, out_root = Path(args.queue), Path(args.out)
    jobs = find_jobs(queue, args.only)
    if not jobs:
        print(f"요청이 없어요: {queue} 아래에 <곡>/<편곡>/request.json 이 필요해요.", file=sys.stderr)
        sys.exit(4)
    out_root.mkdir(parents=True, exist_ok=True)
    print(f"요청 {len(jobs)}개 · 출력 {out_root}" + (" · [dry-run]" if args.dry_run else ""))

    t_load = time.time()
    pipe = make_pipe(args)
    load_seconds = round(time.time() - t_load, 1)
    print(f"모델 준비 {load_seconds:.0f}초")

    results = []
    t_all = time.time()
    try:
        for i, (rel, req) in enumerate(jobs, 1):
            print(f"\n[{i}/{len(jobs)}] {rel.as_posix()} …", flush=True)
            rec = run_job(pipe, rel, req, out_root, args.skip_done)
            results.append(rec)
            mark = {"ok": "✔", "failed": "✘", "interrupted": "■"}.get(rec["status"], "?")
            extra = "건너뜀(이미 성공)" if rec.get("skipped") else f"{rec['seconds']}초" + (f" · 오디오 {rec['audio_seconds']:.0f}초" if rec.get("audio_seconds") else "")
            print(f"{mark} {rel.as_posix()} — {extra}" + ("".join(f"\n   ⚠ {w}" for w in rec.get("warnings", []))))
            if rec["status"] == "failed":
                print(f"   원인: {rec.get('error')}")
    except KeyboardInterrupt:
        print("\n■ 사용자가 중단했어요. 지금까지의 결과는 저장돼 있어요.")
    finally:
        close = getattr(pipe, "close", None)
        if close:
            try:
                close()
            except Exception:
                pass

    # 요약은 이번에 돌린 것만이 아니라 out 폴더에 있는 모든 곡의 기록(status.json)에서 모은다
    # (--only/--skip-done 으로 일부만 다시 돌려도 전체 현황이 유지되도록)
    all_items = []
    for sp in sorted(out_root.rglob("status.json")):
        try:
            all_items.append(json.loads(sp.read_text(encoding="utf-8")))
        except Exception:
            pass
    all_items.sort(key=lambda r: r.get("job", ""))
    ok = [r for r in all_items if r["status"] == "ok"]
    bad = [r for r in all_items if r["status"] != "ok"]
    summary = {"total": len(all_items), "ok": len(ok), "failed": len(bad), "this_run": len(results), "seconds": round(time.time() - t_all, 1), "model_load_seconds": load_seconds, "items": all_items}
    (out_root / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    lines = [f"전체 {len(all_items)}개 · 성공 {len(ok)} · 실패 {len(bad)} · 이번 실행 {len(results)}개 {summary['seconds']}초 (모델 준비 {load_seconds}초)", ""]
    for r in all_items:
        lines.append(f"{'OK  ' if r['status'] == 'ok' else 'FAIL'} {r['job']}  {r.get('seconds', '')}s  GPU최대 {str(r.get('gpu_peak_gb')) + 'GB' if r.get('gpu_peak_gb') is not None else '-'}  seed={r.get('seed')}  " + (r.get("error") or "") + "".join(f"  [경고: {w}]" for w in r.get("warnings", [])))
    (out_root / "summary.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(lines))
    sys.exit(2 if bad else 0)


if __name__ == "__main__":
    main()
