#!/bin/bash
# 서버에서 한 번에: 설치·켜기 → 목소리 LoRA 학습 → 결과 zip.  로그: /workspace/run_voice.log
#   NAME=jkvoicef PCAP="Korean, ..., female solo vocal, ..." bash run_voice.sh
NAME=${NAME:-jkvoice}
PCAP=${PCAP:-"Korean, Korean pop ballad, solo vocal, piano and strings, emotional"}
cd /workspace
bash /workspace/hotstep-scripts/setup_hotstep.sh || exit 1
python /workspace/hotstep-scripts/train_voice.py --src /workspace/voice/$NAME --name $NAME --steps 140 --save-every 20 \
  --preview-lyrics /workspace/voice/preview_lyrics.txt --preview-caption "$PCAP"
echo "RUN_VOICE_DONE $?"
