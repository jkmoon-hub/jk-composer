#!/usr/bin/env python3
"""가사 정렬용 받아 적기 — 완성된 곡에서 보컬을 분리(Demucs)한 뒤 Whisper large-v3 로 낱말별 시각을 받아 JSON 으로 저장한다.

  python yue2-server/align_lyrics.py --audio align/audio.mp3 --lyrics align/lyrics.txt --out /workspace/align_out

왜: AI 곡(YuE2)은 악보와 박자가 조금씩 어긋나고, 랩은 음 높이로 맞출 수도 없어서 "소리에서 실제로 들리는 말"의 시각이 필요하다.
세 가지를 만들어 비교한다(어느 쪽이 가사와 가장 잘 맞는지는 이 PC에서 정함):
  vocals_plain.json   분리한 보컬 → 받아 적기 (안내 문구 없음)
  vocals_prompt.json  분리한 보컬 → 받아 적기 (우리 가사의 앞부분을 안내 문구로 줌)
  mix_plain.json      원래 소리(반주 포함) → 받아 적기
각 파일: { segments:[{start,end,text,words:[{word,start,end,probability}]}], text, seconds }
"""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def log(*a):
    print(*a, flush=True)


def lyric_lines(path):
    out = []
    for ln in Path(path).read_text(encoding="utf-8").replace("\r\n", "\n").split("\n"):
        t = ln.strip()
        if t and not (t.startswith("[") and t.endswith("]")):
            out.append(t)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--audio", required=True)
    ap.add_argument("--lyrics", required=True)
    ap.add_argument("--out", default="/workspace/align_out")
    ap.add_argument("--model", default="large-v3")
    ap.add_argument("--prompt-chars", type=int, default=140)
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    audio = Path(args.audio).resolve()

    # 1) 보컬 분리 (Demucs, 두 줄기)
    vocals = out / "vocals.flac"
    if not vocals.exists():
        t0 = time.time()
        log("== 1) 보컬 분리 (Demucs)")
        sep = out / "demucs"
        r = subprocess.run([sys.executable, "-m", "demucs.separate", "-n", "htdemucs", "--two-stems=vocals", "--flac", "-o", str(sep), str(audio)])
        if r.returncode:
            log("⚠ Demucs 실패 — 분리 없이 원래 소리만 받아 적습니다")
        else:
            found = list(sep.rglob("vocals.flac"))
            if found:
                found[0].replace(vocals)
        log(f"   {time.time() - t0:.0f}초")

    # 2) Whisper
    import whisper
    log(f"== 2) Whisper {args.model} 불러오기")
    t0 = time.time()
    model = whisper.load_model(args.model, device="cuda")
    log(f"   {time.time() - t0:.0f}초")
    lines = lyric_lines(args.lyrics)
    prompt = " ".join(lines)[: args.prompt_chars]

    def run(name, src, init):
        t1 = time.time()
        log(f"== 받아 적기: {name}")
        res = model.transcribe(str(src), language="ko", word_timestamps=True, condition_on_previous_text=False, temperature=0.0,
                               initial_prompt=init or None, fp16=True, verbose=False, no_speech_threshold=0.3, compression_ratio_threshold=2.8)
        segs = []
        for s in res["segments"]:
            segs.append({"start": round(s["start"], 3), "end": round(s["end"], 3), "text": s["text"],
                         "words": [{"word": w["word"], "start": round(w["start"], 3), "end": round(w["end"], 3), "probability": round(float(w.get("probability", 0)), 3)} for w in s.get("words", [])]})
        data = {"name": name, "model": args.model, "seconds": round(time.time() - t1, 1), "text": res["text"], "segments": segs}
        (out / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        log(f"   구간 {len(segs)}개 · 낱말 {sum(len(s['words']) for s in segs)}개 · {data['seconds']}초")

    if vocals.exists():
        run("vocals_plain", vocals, "")
        run("vocals_prompt", vocals, prompt)
    run("mix_plain", audio, "")
    log("== 끝")


if __name__ == "__main__":
    main()
