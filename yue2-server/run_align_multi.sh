#!/usr/bin/env bash
# 여러 곡 가사 정렬용 받아 적기를 한 번에: 설치(ffmpeg·Demucs·Whisper) → 곡마다 보컬 분리·받아 적기 → 묶기.
#   사용: cd /workspace && python -m zipfile -e <zip> . && (nohup bash yue2-server/run_align_multi.sh > run_align.log 2>&1 &)
# 입력: align/<곡>/audio.mp3, align/<곡>/lyrics.txt  결과: /workspace/yue2_align_out.zip (align_out/<곡>/*.json), 끝나면 ALIGN_ALL_DONE
set -u
cd "$(dirname "$0")/.."
python --version; nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null || echo "⚠ GPU 가 안 보여요"
command -v ffmpeg >/dev/null 2>&1 || { apt-get update -qq >/dev/null 2>&1; apt-get install -y -qq ffmpeg >/dev/null 2>&1; }
[ -d dmx ] || python -m venv --system-site-packages dmx
dmx/bin/pip install -q demucs openai-whisper 2>&1 | tail -3
for d in align/*/; do
  k=$(basename "$d")
  echo "[$(date +%T)] == $k"
  dmx/bin/python yue2-server/align_lyrics.py --audio "$d/audio.mp3" --lyrics "$d/lyrics.txt" --out "/workspace/align_out/$k" || echo "⚠ $k 실패"
done
python - <<'PY'
import zipfile
from pathlib import Path
out = Path("/workspace/align_out")
name = "/workspace/yue2_align_out.zip"
with zipfile.ZipFile(name, "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(out.rglob("*.json")):
        z.write(p, "align_out/" + p.relative_to(out).as_posix())
print("묶음:", name, Path(name).stat().st_size, "바이트")
PY
sha256sum /workspace/yue2_align_out.zip
echo "[$(date +%T)] ALIGN_ALL_DONE"
