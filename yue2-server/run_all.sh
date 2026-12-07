#!/usr/bin/env bash
# 설치 → 일괄 생성 → 결과 묶기를 한 번에. 사용: bash yue2-server/run_all.sh
# 곡이 일부 실패해도 결과 묶기까지 진행한다 (정지 전에 꼭 결과 zip을 받으세요 — 정지하면 데이터가 삭제됩니다).
set -u
cd "$(dirname "$0")/.."
bash yue2-server/setup.sh || { echo "설치 실패 — 위 메시지를 확인하세요."; exit 1; }
mkdir -p /workspace/yue2-out
python yue2-server/probe.py --out /workspace/yue2-out/probe.json   # 환경·호출 규격 점검(몇 초) — 결과 zip에 같이 담긴다
python yue2-server/run_batch.py "$@"
code=$?
python yue2-server/pack_results.py
echo "run_batch 종료 코드: $code (0=전부 성공, 2=일부 실패, 3=YuE2 없음)"
exit $code
