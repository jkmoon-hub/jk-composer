#!/bin/bash
# 리드·화음 나눠 변환(30곡 등). 올린 것: /workspace/hv/<곡>/vocals.flac + hv/pitch.json, /workspace/model/<pth>, <index>
#   PTH=jkrvc2_200e_17000s.pth INDEX=jkrvc2.index bash job_harmony.sh
set -e
log() { echo "[$(date +%H:%M:%S)] $*"; }
cd /workspace
PTH=${PTH:-jkrvc2_200e_17000s.pth}; INDEX=${INDEX:-jkrvc2.index}
log "== 설치"
bash yue2-server/rvc/setup_rvc.sh > /workspace/setup_rvc.log 2>&1 || { tail -30 /workspace/setup_rvc.log; exit 1; }
tail -3 /workspace/setup_rvc.log
log "== 리드·화음 나눠 변환"
python3 yue2-server/rvc/convert_all.py --vocals-dir /workspace/hv --pth /workspace/model/$PTH --index /workspace/model/$INDEX \
  --pitch-map /workspace/hv/pitch.json --split-harmony --skip-model --name jkrvc2 --out /workspace/hv
log "== 묶기(flac)"
P=/workspace/harm_pack; rm -rf $P; mkdir -p $P
for d in /workspace/rvc_out/*/; do
  k=$(basename $d); [ -f $d/converted_lead.wav ] || continue; mkdir -p $P/$k
  for f in converted_lead converted_backing; do ffmpeg -v error -y -i $d/$f.wav -c:a flac -sample_fmt s32 $P/$k/$f.flac; done
done
cp /workspace/rvc_out/pitch_used.json $P/
cd $P && python3 -m zipfile -c /workspace/harm_result.zip */ pitch_used.json && cd /workspace
sha256sum harm_result.zip
log "HARM_DONE $(stat -c %s harm_result.zip)"
