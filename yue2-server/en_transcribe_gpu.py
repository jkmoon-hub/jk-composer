"""영어 곡 받아 적기 (서버 GPU, openai-whisper) — 분리 보컬 → 낱말 시각 JSON (PC 의 en_transcribe.py 와 같은 모양).
  dmx/bin/python yue2-server/en_transcribe_gpu.py --out /workspace/align_en <vocals.wav|flac> ...
  각 파일의 부모 폴더 이름(예: firerainen_s2611)으로 <out>/<이름>/en_vocals.json 을 씀.
PC 에서는 tools/en-lyric-timing.mjs --words en_vocals.json --lyrics lyrics.txt 로 줄 시각을 만든다.
align_lyrics.py 는 language="ko" 고정이라 영어 곡에는 이걸 쓴다.
"""
import argparse
import json
import time
from pathlib import Path

import whisper

ap = argparse.ArgumentParser()
ap.add_argument("files", nargs="+")
ap.add_argument("--out", required=True)
ap.add_argument("--model", default="medium.en")
a = ap.parse_args()
m = whisper.load_model(a.model)
for f in a.files:
    t0 = time.time()
    r = m.transcribe(f, language="en", word_timestamps=True, condition_on_previous_text=False, temperature=0.0)
    res = {"segments": [{"start": s["start"], "end": s["end"], "text": s["text"],
                         "words": [{"word": w["word"], "start": w["start"], "end": w["end"], "probability": w.get("probability", 0)}
                                   for w in s.get("words", [])]} for s in r["segments"]]}
    res["text"] = " ".join(s["text"] for s in res["segments"])
    res["seconds"] = round(time.time() - t0, 1)
    d = Path(a.out) / Path(f).parent.name
    d.mkdir(parents=True, exist_ok=True)
    (d / "en_vocals.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    print("EN", Path(f).parent.name, res["seconds"], "s |", res["text"][:80], flush=True)
print("EN_DONE", flush=True)
