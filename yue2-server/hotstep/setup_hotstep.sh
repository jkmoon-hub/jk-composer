#!/bin/bash
# RunPod(리눅스, NVIDIA)에 HOT-Step(YuE2 LoRA 학습기, MIT, scragnog/HOT-Step-CPP)을 설치하고 켠다.
#   bash setup_hotstep.sh            → /workspace/hotstep, 서버 http://127.0.0.1:3011
# 순서: GPU 확인 → 릴리스 받기·SHA256 확인 → CUDA 라이브러리 확인 → 학습 모델 묶음(yue2-aitk-training 11.1GB) → 서버 켜기·대기
set -e
VER=${HOTSTEP_VER:-v1.5.1}
ROOT=/workspace/hotstep
ASSET=HOT-Step-CPP-$VER-linux-x64-cuda12.8.tar.gz
URL=https://github.com/scragnog/HOT-Step-CPP/releases/download/$VER
CUDA_LIBS=/workspace/cuda12
PACK=${HOTSTEP_PACK:-yue2-aitk-training}
log() { echo "[$(date +%H:%M:%S)] $*"; }

log "== GPU"
nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader
df -h /workspace | tail -1

if [ ! -f "$ROOT/VERSION" ]; then
  log "== HOT-Step $VER 받기"
  cd /workspace
  # GitHub 은 서버에 따라 연결 하나당 0.2MB/s 로 막힐 때가 있어(2026-11-15) 16개 구간으로 나눠 동시에 받음
  python3 - "$URL/$ASSET" "$ASSET" <<'PYEOF'
import sys, threading, urllib.request
url, out = sys.argv[1], sys.argv[2]
r = urllib.request.urlopen(urllib.request.Request(url, method="HEAD")); final = r.geturl(); size = int(r.headers["Content-Length"])
N = 16; step = size // N + 1; parts = [b""] * N
def get(i):
    lo, hi = i * step, min(size - 1, (i + 1) * step - 1)
    for _ in range(5):
        try:
            parts[i] = urllib.request.urlopen(urllib.request.Request(final, headers={"Range": f"bytes={lo}-{hi}"}), timeout=120).read()
            if len(parts[i]) == hi - lo + 1:
                return
        except Exception as e:
            print("retry", i, e, flush=True)
ts = [threading.Thread(target=get, args=(i,)) for i in range(N)]
[t.start() for t in ts]; [t.join() for t in ts]
open(out, "wb").write(b"".join(parts))
PYEOF
  wget -q -O "$ASSET.sha256" "$URL/$ASSET.sha256"
  want=$(grep -oE '[0-9a-f]{64}' "$ASSET.sha256" | head -1)
  got=$(sha256sum "$ASSET" | cut -d' ' -f1)
  [ "$want" = "$got" ] || { log "SHA256 불일치: $want vs $got"; exit 1; }
  log "SHA256 확인 $got"
  mkdir -p "$ROOT"
  tar -xzf "$ASSET" -C "$ROOT" --strip-components=1
  rm -f "$ASSET"
fi
log "설치 버전 $(cat $ROOT/VERSION)"

libdirs() { echo "$ROOT/engine:$CUDA_LIBS/nvidia/cuda_runtime/lib:$CUDA_LIBS/nvidia/cublas/lib:/usr/local/cuda/lib64:${LD_LIBRARY_PATH}"; }
missing() {
  LD_LIBRARY_PATH=$(libdirs) ldd "$ROOT/engine/ace-server" $(ls "$ROOT"/engine/*ggml*.so 2>/dev/null) 2>/dev/null | grep "not found" | awk '{print $1}' | sort -u
}
if [ -n "$(missing)" ]; then
  log "== CUDA 12 라이브러리 설치: $(missing | tr '\n' ' ')"
  pip install -q --target "$CUDA_LIBS" nvidia-cuda-runtime-cu12 nvidia-cublas-cu12
fi
[ -z "$(missing)" ] || { log "엔진 라이브러리 여전히 없음: $(missing | tr '\n' ' ')"; exit 1; }
log "엔진 라이브러리 OK"

log "== 모델 묶음 $PACK"
python -c "import huggingface_hub" 2>/dev/null || pip install -q huggingface_hub
HF_HUB_ENABLE_HF_TRANSFER=0 python - "$ROOT" "$PACK" <<'EOF'
import json, os, shutil, sys
from huggingface_hub import hf_hub_download
root, pack_id = sys.argv[1], sys.argv[2]
reg_path = next(p for p in (f"{root}/server/data/model-registry.json", f"{root}/server/src/data/model-registry.json",
                            f"{root}/server/dist/data/model-registry.json") if os.path.exists(p))
reg = json.load(open(reg_path))
files = {f["id"]: f for f in reg["files"]}
pack = next(p for p in reg["packs"] if p["id"] == pack_id)
def fetch(repo, rp, dest, size=None):
    if os.path.exists(dest) and (size is None or os.path.getsize(dest) == size):
        print("  있음", os.path.basename(dest), flush=True); return
    print("  받는 중", os.path.basename(dest), flush=True)
    tmp = "/workspace/hf-tmp"
    got = hf_hub_download(repo, rp, local_dir=tmp)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    shutil.move(got, dest); shutil.rmtree(tmp, ignore_errors=True)
    if size and os.path.getsize(dest) != size:
        raise SystemExit(f"크기 불일치 {dest}")
for fid in pack["fileIds"]:
    f = files[fid]
    if f["filename"].lower().endswith(".dll"):
        continue
    folder = os.path.join(root, "models", f.get("subdir", ""))
    fetch(f["repo"], f.get("repoPath", f["filename"]), os.path.join(folder, f["filename"]), f.get("sizeBytes"))
    for c in f.get("companions", []):
        fetch(f["repo"], c["repoPath"], os.path.join(folder, c["filename"]))
print("모델 완료", flush=True)
EOF

log "== 서버 켜기"
pkill -f "HOT-Step.sh" 2>/dev/null || true
pkill -f "server/server.mjs" 2>/dev/null || true
pkill -f "engine/ace-server" 2>/dev/null || true
sleep 2
cd "$ROOT"
SERVER_PORT=3011 HOT_STEP_ROOT=$ROOT LD_LIBRARY_PATH=$(libdirs) BROWSER=none nohup bash "$ROOT/HOT-Step.sh" > /workspace/hotstep-server.log 2>&1 &
# ACE 모델은 받지 않으므로 '엔진 준비'까지 기다리지 않고, 서버가 응답하면 YuE2 로 바꾼다.
up=0
for i in $(seq 1 120); do
  sleep 2
  if curl -s -m 3 http://127.0.0.1:3011/api/health >/dev/null 2>&1; then up=1; break; fi
done
[ $up = 1 ] || { log "서버가 안 켜짐 — 로그 끝:"; tail -40 /workspace/hotstep-server.log; exit 1; }
TOKEN=$(curl -s http://127.0.0.1:3011/api/auth/auto | python -c "import sys,json; print(json.load(sys.stdin)['token'])")
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"id":"yue2"}' http://127.0.0.1:3011/api/backends/active; echo
for i in $(seq 1 60); do
  sleep 3
  h=$(curl -s -m 3 http://127.0.0.1:3011/api/health)
  echo "$h" | python -c "import sys,json; h=json.load(sys.stdin); sys.exit(0 if h.get('engine',{}).get('ready') else 1)" 2>/dev/null && break
done
log "서버 상태: $(curl -s http://127.0.0.1:3011/api/health | head -c 400)"
log "학습 준비 상태: $(curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3011/api/training/capabilities | head -c 600)"
