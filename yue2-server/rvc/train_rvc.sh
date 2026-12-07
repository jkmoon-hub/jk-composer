#!/bin/bash
# 목소리 변환 모델 학습. 자료: $DATA(기본 /workspace/rvc_data)/*.wav (무반주 보컬). 결과: Applio/logs/<이름>/ (.pth 50회마다, .index)
#   NAME=jkrvc EPOCHS=300 bash train_rvc.sh
set -e
NAME=${NAME:-jkrvc}; EPOCHS=${EPOCHS:-300}; SR=${SR:-40000}; DATA=${DATA:-/workspace/rvc_data}; BATCH=${BATCH:-8}
log() { echo "[$(date +%H:%M:%S)] $*"; }
cd /workspace/Applio
PY=.venv/bin/python
C=$(nproc); [ "$C" -gt 12 ] && C=12
log "== 자르기"
$PY core.py preprocess --model-name $NAME --dataset-path $DATA --sample-rate $SR --cpu-cores $C --cut-preprocess Automatic --normalization-mode post 2>&1 | tail -5
log "== 음높이, 특징 뽑기"
$PY core.py extract --model-name $NAME --f0-method rmvpe --cpu-cores $C --gpu 0 --sample-rate $SR --embedder-model contentvec 2>&1 | tail -5
log "== 학습 $EPOCHS 회"
$PY core.py train --model-name $NAME --save-every-epoch 50 --total-epoch $EPOCHS --sample-rate $SR --batch-size $BATCH --gpu 0 --index-algorithm Auto 2>&1 | tee /workspace/train_$NAME.log | tail -40
log "== 검색 파일(index)"
$PY core.py index --model-name $NAME --index-algorithm Auto 2>&1 | tail -3
ls -la logs/$NAME | grep -E "\.pth|\.index" || true
log "RVC_TRAIN_DONE"
