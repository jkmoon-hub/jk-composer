#!/usr/bin/env bash
# YuE2 서버 설치 (RunPod 등 Linux + NVIDIA GPU, 한 번만 실행). 사용: bash yue2-server/setup.sh
# 설치 명령은 모델 카드(https://huggingface.co/m-a-p/YuE2-3B)와 지난번 서버에서 만난 문제 해결을 그대로 옮겼다.
set -u
WORK="${WORK:-/workspace}"
WHEEL_DIR="$WORK/wheel"
PIP="python -m pip install --break-system-packages"   # Ubuntu 24.04 템플릿은 이 옵션이 있어야 설치됨

echo "== 0) 환경 확인 =="
python --version || { echo "python 이 없어요"; exit 1; }
if command -v nvidia-smi >/dev/null 2>&1; then nvidia-smi --query-gpu=name,memory.total --format=csv,noheader; else echo "⚠ nvidia-smi 가 없어요 — GPU 서버가 맞는지 확인하세요 (24GB NVIDIA GPU 필요)"; fi

if python -c "from yue2 import YuE2Pipeline" >/dev/null 2>&1; then
  echo "✔ YuE2 가 이미 설치돼 있어요 — 설치를 건너뜁니다."
  exit 0
fi

echo "== 1) huggingface-hub 고정 설치 =="
$PIP huggingface-hub==0.36.2 || { echo "❌ huggingface-hub 설치 실패"; exit 1; }

echo "== 2) yue2_infer wheel 내려받기 =="
mkdir -p "$WHEEL_DIR"
python - <<PY || { echo "❌ wheel 내려받기 실패 (인터넷/허깅페이스 접속 확인)"; exit 1; }
from huggingface_hub import hf_hub_download
p = hf_hub_download("m-a-p/YuE2-3B", "yue2_infer-0.1.5-py3-none-any.whl", local_dir="$WHEEL_DIR")
print("받음:", p)
PY

echo "== 3) yue2_infer 설치 =="
$PIP "$WHEEL_DIR/yue2_infer-0.1.5-py3-none-any.whl" || { echo "❌ yue2_infer 설치 실패"; exit 1; }

echo "== 4) 알려진 충돌 정리: torchvision/torchaudio 제거 =="
# 지난번 설치 때 'torchvision::nms does not exist' 오류가 나서 이렇게 해결했다 (YuE2는 둘 다 필요 없음)
python -m pip uninstall -y --break-system-packages torchvision torchaudio >/dev/null 2>&1 || true

echo "== 5) 동작 확인 =="
if python -c "from yue2 import YuE2Pipeline; print('YuE2Pipeline 불러오기 OK')"; then
  echo "✔ 설치 완료. 모델 가중치(약 7.8GB)는 첫 곡을 만들 때 자동으로 내려받아요."
else
  echo "❌ import 실패. 위 오류 메시지를 확인하세요 (torchvision 관련이면 4번 줄 명령을 다시 실행)."
  exit 1
fi
