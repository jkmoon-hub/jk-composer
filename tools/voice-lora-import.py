"""서버에서 받은 목소리 LoRA 학습 결과 zip → 결과 폴더 + 들어 볼 파일 + 목차.

  python tools/voice-lora-import.py <받은 zip> [--out yue2-out/voice-lora/jkvoice] [--sha256 <서버 값>]

- zip 무결성(CRC) 검사, (주면) SHA256 대조
- 걸음별 어댑터: adapters/jkvoice_yue2_joint_{ar,nar}_stepN.safetensors
- 미리듣기: listen/jkvoice_stepNNN.mp3 (서버가 걸음마다 같은 가사·시드로 만든 150초 곡) + 비교_후렴.mp3(걸음별 같은 구간 이어 붙임)
- 목차.txt: 걸음별 학습 수치(작곡 ar_ce, 음색 nar_mse)와 파일 안내
"""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("zip")
    ap.add_argument("--out", default="yue2-out/voice-lora/jkvoice")
    ap.add_argument("--sha256", default="")
    ap.add_argument("--name", default="jkvoice", help="파일 이름 앞부분")
    ap.add_argument("--clip-start", type=float, default=40.0, help="비교 파일에 쓸 구간 시작(초)")
    ap.add_argument("--clip", type=float, default=20.0)
    a = ap.parse_args()
    zp, out = Path(a.zip), Path(a.out)
    if a.sha256:
        got = sha256(zp)
        print("SHA256", "일치" if got == a.sha256 else f"불일치! {got}")
        if got != a.sha256:
            sys.exit(1)
    z = zipfile.ZipFile(zp)
    bad = z.testzip()
    if bad:
        sys.exit(f"CRC 오류: {bad}")
    print("CRC OK", len(z.namelist()), "파일")
    (out / "adapters").mkdir(parents=True, exist_ok=True)
    (out / "listen").mkdir(parents=True, exist_ok=True)
    (out / "raw").mkdir(parents=True, exist_ok=True)
    steps = {}
    wavs = []
    for n in z.namelist():
        base = n.split("/")[-1]
        if base.endswith(".safetensors"):
            dest = out / "adapters" / base
        elif base.endswith(".wav"):
            dest = out / "raw" / base
            wavs.append(dest)
        else:
            dest = out / "raw" / n.replace("/", "__")
        with z.open(n) as src, open(dest, "wb") as dst:
            shutil.copyfileobj(src, dst, 1 << 20)
        if base == "train.jsonl":
            for line in dest.read_text(encoding="utf-8").splitlines():
                try:
                    j = json.loads(line)
                except ValueError:
                    continue
                if j.get("stage") == "joint":
                    steps[j["step"]] = j
    # 걸음별 평균(직전 20걸음) 수치
    def avg(lo, hi, key):
        v = [steps[s][key] for s in range(lo, hi + 1) if s in steps and key in steps[s]]
        return sum(v) / len(v) if v else float("nan")

    clips = []
    rows = []
    for w in sorted(wavs, key=lambda p: int(re.search(r"step-(\d+)", p.name).group(1))):
        st = int(re.search(r"step-(\d+)", w.name).group(1))
        mp3 = out / "listen" / f"{a.name}_step{st:03d}.mp3"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(w), "-b:a", "256k", str(mp3)], check=True)
        c = out / "listen" / f".clip_{st:03d}.wav"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(a.clip_start), "-t", str(a.clip), "-i", str(w), "-af",
                        f"afade=t=in:d=0.3,afade=t=out:st={a.clip - 1}:d=1,apad=pad_dur=1.5", "-ar", "48000", "-ac", "2", str(c)], check=True)
        clips.append(c)
        rows.append(f"  {st:3d}걸음  {a.name}_step{st:03d}.mp3   작곡 ar_ce {avg(st - 19, st, 'ar_ce'):.2f} · 음색 nar_mse {avg(st - 19, st, 'nar_mse'):.3f}")
    if clips:
        cmp = out / "listen" / f"비교_{int(a.clip_start)}초부터_{len(clips)}개.mp3"
        subprocess.run(["ffmpeg", "-v", "error", "-y", *sum((["-i", str(c)] for c in clips), []), "-filter_complex",
                        "".join(f"[{i}:a]" for i in range(len(clips))) + f"concat=n={len(clips)}:v=0:a=1", "-b:a", "256k", str(cmp)], check=True)
        for c in clips:
            c.unlink()
    lines = ["목소리 LoRA 학습 결과 — 걸음(저장본)별 미리듣기", "",
             "각 mp3 = 그 걸음의 LoRA 로 만든 같은 곡(우리 곡 'Ocean Line' 가사, 같은 시드 424242, 150초 초안 품질).",
             "학습할수록 목소리가 사장님 목소리에 가까워지다가, 너무 많이 하면 발음·소리가 망가질 수 있어요.",
             "가장 닮았으면서 망가지지 않은 걸음을 골라 주세요. 그 걸음의 ar·nar 파일이 '우리 가수' LoRA 가 됩니다.", ""]
    lines += rows
    lines += ["", f"비교 파일: 각 걸음의 {int(a.clip_start)}~{int(a.clip_start + a.clip)}초 구간을 20→140 순서로 이어 붙임(사이 1.5초 쉼).",
              "숫자(ar_ce·nar_mse)는 학습 손실이라 낮다고 꼭 좋은 건 아니에요. 귀로 고르는 게 우선이에요.",
              "", "파일: adapters/ (걸음별 ar·nar), raw/ (원본 wav·악보·학습 기록)"]
    (out / "목차.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
