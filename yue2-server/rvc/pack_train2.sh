#!/bin/bash
# 학습 결과(50회마다 저장본)로 시험 보컬을 변환하고 묶음. 학습을 중간에 끊었을 때도 이것만 따로 돌리면 됨.
set -e
log() { echo "[$(date +%H:%M:%S)] $*"; }
NAME=${NAME:-jkrvc2}
cd /workspace/Applio
L=logs/$NAME
ls $L/*.index >/dev/null 2>&1 || .venv/bin/python core.py index --model-name $NAME --index-algorithm Auto 2>&1 | tail -3
IDX=$(ls $L/*.index | grep -v trained | head -1); [ -n "$IDX" ] || IDX=$(ls $L/*.index | head -1)
O=/workspace/test2_out; mkdir -p $O
for P in $(ls $L/${NAME}_*e_*.pth | sort -t_ -k2 -n); do
  E=$(basename $P | sed -E 's/.*_([0-9]+)e_.*/\1/')
  for V in /workspace/test2/*.flac; do
    K=$(basename $V .flac)
    PT=$(python3 -c "import json;print(json.load(open('/workspace/test2/pitch.json')).get('$K',0))")
    .venv/bin/python core.py infer --input-path $V --output-path $O/${K}_e${E}.wav --pth-path $P --index-path $IDX \
      --pitch $PT --index-rate 0.5 --protect 0.33 --f0-method rmvpe --export-format WAV > /dev/null
    ffmpeg -v error -y -i $O/${K}_e${E}.wav -c:a flac $O/${K}_e${E}.flac && rm $O/${K}_e${E}.wav
    log "시험 변환 $K ${E}회 (음높이 $PT)"
  done
done
cd /workspace
rm -f train2_result.zip
python3 - <<PY
import glob, os, zipfile
with zipfile.ZipFile("/workspace/train2_result.zip", "w", zipfile.ZIP_STORED) as z:
    for f in sorted(glob.glob("/workspace/Applio/logs/$NAME/${NAME}_*e_*.pth")) + glob.glob("/workspace/Applio/logs/$NAME/*.index") + glob.glob("/workspace/Applio/logs/$NAME/*.json"):
        z.write(f, "model/" + os.path.basename(f))
    for f in sorted(glob.glob("/workspace/test2_out/*.flac")):
        z.write(f, "test/" + os.path.basename(f))
    for f in ["/workspace/train_$NAME.log", "/workspace/prep2/report.json"]:
        if os.path.exists(f):
            z.write(f, "log/" + os.path.basename(f))
PY
sha256sum train2_result.zip
log "JOB_DONE $(stat -c %s train2_result.zip)"
