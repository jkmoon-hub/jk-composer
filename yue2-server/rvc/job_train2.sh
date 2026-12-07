#!/bin/bash
# 목소리 변환 모델 재학습(2차): 고품질 보컬 추출 → 학습 → 시험 변환 → 묶기.
#   cd /workspace && (nohup bash yue2-server/rvc/job_train2.sh > /workspace/job.log 2>&1 &)
# 올린 것: /workspace/in2/(녹음, '목소리만' 이름은 분리 안 함), /workspace/test2/(시험 변환할 보컬 flac + pitch.json)
set -e
log() { echo "[$(date +%H:%M:%S)] $*"; }
cd /workspace
NAME=${NAME:-jkrvc2}; EPOCHS=${EPOCHS:-200}
log "== 설치"
bash yue2-server/rvc/setup_rvc.sh > /workspace/setup_rvc.log 2>&1 || { tail -30 /workspace/setup_rvc.log; exit 1; }
tail -4 /workspace/setup_rvc.log
log "== 보컬 고품질 추출"
/workspace/sep/bin/python yue2-server/rvc/prep_vocals.py /workspace/in2 /workspace/prep2 --data /workspace/rvc_data2
cd /workspace/prep2 && python3 -m zipfile -c /workspace/vocals2.zip final stage1 report.json && cd /workspace
sha256sum vocals2.zip
log "VOCALS_READY $(stat -c %s vocals2.zip)"
log "== 학습"
NAME=$NAME EPOCHS=$EPOCHS DATA=/workspace/rvc_data2 bash yue2-server/rvc/train_rvc.sh
bash yue2-server/rvc/pack_train2.sh
