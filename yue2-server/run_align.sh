#!/usr/bin/env bash
# 가사 정렬용 받아 적기를 한 번에: 설치(ffmpeg·Demucs·Whisper) → 보컬 분리 → 받아 적기 → 결과 묶기.
#   사용: cd /workspace && python -m zipfile -e <align zip> . && bash yue2-server/run_align.sh
# 입력: align/audio.mp3 (곡), align/lyrics.txt (가사). 결과: /workspace/yue2_align_out.zip (정지 전에 꼭 받으세요 — 정지하면 데이터가 삭제됩니다)
set -u
cd "$(dirname "$0")/.."
echo "== 0) 환경 확인"
python --version; nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null || echo "⚠ GPU 가 안 보여요"
command -v ffmpeg >/dev/null 2>&1 || { echo "ffmpeg 설치"; apt-get update -qq >/dev/null 2>&1; apt-get install -y -qq ffmpeg >/dev/null 2>&1; }
command -v ffmpeg >/dev/null 2>&1 && echo "ffmpeg OK" || echo "⚠ ffmpeg 설치 실패"
echo "== 1) 설치: Demucs · Whisper (가상환경, 시스템 torch 재사용)"
[ -d dmx ] || python -m venv --system-site-packages dmx
dmx/bin/pip install -q demucs openai-whisper 2>&1 | tail -3
echo "== 2) 받아 적기"
dmx/bin/python yue2-server/align_lyrics.py --audio align/audio.mp3 --lyrics align/lyrics.txt --out /workspace/align_out
code=$?
python - <<'PY'
import zipfile, time
from pathlib import Path
out = Path("/workspace/align_out")
name = "/workspace/yue2_align_out.zip"
with zipfile.ZipFile(name, "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(out.rglob("*.json")):
        z.write(p, "align_out/" + p.relative_to(out).as_posix())
print("묶음:", name, Path(name).stat().st_size, "바이트")
PY
echo "align 종료 코드: $code"
exit $code
