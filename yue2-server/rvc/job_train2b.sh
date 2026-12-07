#!/bin/bash
# 2차 학습 다시: 가라오케가 지운 '혼자 부른 구간' 되살린 자료로 학습 → 시험 변환 → 묶기.
set -e
log() { echo "[$(date +%H:%M:%S)] $*"; }
cd /workspace
NAME=${NAME:-jkrvc2}; EPOCHS=${EPOCHS:-200}
/workspace/sep/bin/python yue2-server/rvc/dereverb_vocals.py /workspace/prep2 2>&1 | grep -v "it/s\|INFO"
/workspace/sep/bin/python yue2-server/rvc/merge_lead.py /workspace/prep2 --data /workspace/rvc_data2
cd /workspace/prep2 && python3 -m zipfile -c /workspace/merged2.zip merge.json $(ls final/*_merged.wav) && cd /workspace
sha256sum merged2.zip
log "MERGED_READY $(stat -c %s merged2.zip)"
rm -rf /workspace/Applio/logs/$NAME
NAME=$NAME EPOCHS=$EPOCHS DATA=/workspace/rvc_data2 bash yue2-server/rvc/train_rvc.sh
bash yue2-server/rvc/pack_train2.sh
