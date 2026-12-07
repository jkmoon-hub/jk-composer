#!/bin/bash
# 목소리 변환(RVC 계열, Applio — MIT, IAHispano/Applio) + 보컬 분리(audio-separator — MIT) 설치.
# 각각 따로 가상환경(uv, 파이썬 3.11)이라 YuE2·HOT-Step 쪽 패키지와 섞이지 않음.
#   bash setup_rvc.sh   → /workspace/Applio/.venv , /workspace/sep
set -e
log() { echo "[$(date +%H:%M:%S)] $*"; }
cd /workspace
command -v ffmpeg >/dev/null || { apt-get update -qq >/dev/null; apt-get install -y -qq ffmpeg >/dev/null; }
python3 -m pip install -q uv 2>/dev/null || python3 -m pip install -q --break-system-packages uv
UV="python3 -m uv"
log "== Applio 받기"
[ -d Applio ] || git clone -q --depth 1 https://github.com/IAHispano/Applio.git
cd Applio
log "커밋 $(git rev-parse --short HEAD)"
[ -d .venv ] || $UV venv -q -p 3.11 .venv
$UV pip install -q --python .venv/bin/python -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cu128 --index-strategy unsafe-best-match 2>&1 | tail -5
.venv/bin/python -c "import torch;print('torch',torch.__version__,'cuda',torch.cuda.is_available())"
log "== Applio 기본 모델(contentvec, rmvpe, 사전학습 HiFi-GAN)"
.venv/bin/python core.py prerequisites --pretraineds-hifigan --models --no-exe 2>&1 | tail -5
log "== 보컬 분리기"
cd /workspace
[ -d sep ] || $UV venv -q -p 3.11 sep
$UV pip install -q --python sep/bin/python "audio-separator[gpu]" --extra-index-url https://download.pytorch.org/whl/cu128 --index-strategy unsafe-best-match 2>&1 | tail -3
sep/bin/python -c "import torch;print('sep torch',torch.__version__,torch.cuda.is_available())"
log "RVC_SETUP_DONE"
