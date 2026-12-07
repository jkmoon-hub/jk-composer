#!/usr/bin/env python3
"""결과 묶기 — out 폴더를 zip 하나로 만든다 (여러 파일을 하나로 받는 게 편해서).

  python yue2-server/pack_results.py                    # /workspace/yue2-out → /workspace/yue2_out_날짜-시각.zip

받는 방법(지난번 확인): 크롬 주소창에 Jupyter 주소 + /files/workspace/<zip 이름>?download=1 을 직접 열기.
※ 서버를 정지하면 데이터가 전부 삭제돼요 — 받은 것을 확인한 뒤에 정지하세요.
"""
import argparse
import os
import sys
import time
import zipfile
from pathlib import Path

STORED = {".flac", ".npy", ".wav", ".mp3", ".zip"}   # 이미 압축된 파일은 다시 압축하지 않는다 (빠르게)
for _s in (sys.stdout, sys.stderr):                  # 윈도우 콘솔(cp949)에서도 한글이 깨지지 않게
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def main():
    ap = argparse.ArgumentParser(description="YuE2 결과 묶기")
    ap.add_argument("--out", default="/workspace/yue2-out")
    ap.add_argument("--zip", default="")
    args = ap.parse_args()
    out = Path(args.out)
    if not out.is_dir() or not any(out.rglob("*")):
        print(f"묶을 결과가 없어요: {out}", file=sys.stderr)
        sys.exit(1)
    name = args.zip or str(out.parent / time.strftime("yue2_out_%Y%m%d-%H%M%S.zip"))
    n = 0
    with zipfile.ZipFile(name, "w") as z:
        for p in sorted(out.rglob("*")):
            if p.is_file():
                z.write(p, p.relative_to(out).as_posix(), compress_type=zipfile.ZIP_STORED if p.suffix.lower() in STORED else zipfile.ZIP_DEFLATED)
                n += 1
    size = os.path.getsize(name) / 1048576
    print(f"묶음: {name}  ({n}개 파일, {size:.1f}MB)")
    base = Path(name).name
    pod = os.environ.get("RUNPOD_POD_ID")
    where = f"https://{pod}-8888.proxy.runpod.net" if pod else "<Jupyter 주소>"
    print(f"받기: 크롬에서 {where}/files/workspace/{base}?download=1  를 직접 여세요 (Jupyter 루트가 / 라서 /files/workspace/…)")


if __name__ == "__main__":
    main()
