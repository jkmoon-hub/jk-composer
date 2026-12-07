#!/usr/bin/env python3
"""서버 점검 — 모델을 올리지 않고(몇 초) 환경과 YuE2 호출 규격을 조사해서 probe.json 으로 저장한다.

  python yue2-server/probe.py --out /workspace/yue2-out/probe.json

알려 주는 것: GPU, python/torch/설치된 패키지 버전, YuE2Pipeline 의 from_pretrained·__call__ 인자 목록과 설명.
→ 이 파일을 받아 보면 run_batch.py 가 YuE2에 넘기는 인자(seed·abc·cfg_scale 등)가 맞는지 바로 확인할 수 있다.
"""
import argparse
import importlib.metadata as md
import inspect
import json
import platform
import sys
from pathlib import Path

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def version(pkg):
    try:
        return md.version(pkg)
    except Exception:
        return None


def sig(fn):
    try:
        return str(inspect.signature(fn))
    except Exception as e:
        return f"(읽을 수 없음: {e})"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/workspace/yue2-out/probe.json")
    args = ap.parse_args()
    info = {"python": sys.version.split()[0], "platform": platform.platform(),
            "packages": {p: version(p) for p in ("yue2-infer", "yue2_infer", "huggingface-hub", "torch", "torchvision", "torchaudio", "transformers", "numpy", "soundfile")}}
    try:
        import torch
        info["cuda_available"] = bool(torch.cuda.is_available())
        if torch.cuda.is_available():
            p = torch.cuda.get_device_properties(0)
            info["gpu"] = {"name": p.name, "total_gb": round(p.total_memory / 1073741824, 1), "bf16": bool(torch.cuda.is_bf16_supported())}
    except Exception as e:
        info["torch_error"] = f"{type(e).__name__}: {e}"
    try:
        import yue2
        from yue2 import YuE2Pipeline
        info["yue2_module"] = getattr(yue2, "__file__", None)
        info["yue2_version"] = getattr(yue2, "__version__", None)
        info["from_pretrained"] = sig(YuE2Pipeline.from_pretrained)
        info["call_signature"] = sig(YuE2Pipeline.__call__)
        info["call_doc"] = (inspect.getdoc(YuE2Pipeline.__call__) or "")[:2500]
        info["class_doc"] = (inspect.getdoc(YuE2Pipeline) or "")[:1500]
        info["public_methods"] = sorted(n for n in dir(YuE2Pipeline) if not n.startswith("_"))
        want = {"style", "lyrics", "cot", "seed", "abc", "cfg_scale"}
        params = inspect.signature(YuE2Pipeline.__call__).parameters
        have = set(params)
        has_kwargs = any(p.kind is inspect.Parameter.VAR_KEYWORD for p in params.values())
        info["run_batch_args_check"] = {"passed_by_run_batch": sorted(want), "missing_in_signature": sorted(want - have), "accepts_var_kwargs": has_kwargs,
                                        "note": "missing 이 있어도 accepts_var_kwargs 가 true 면 **kwargs 로 받는 것(abc·cot·seed 는 실제 호출로 확인됨, cfg_scale 은 모델 카드 예시에만 있음)"}
        info["status"] = "ok"
    except Exception as e:
        info["status"] = "yue2 를 불러오지 못함"
        info["error"] = f"{type(e).__name__}: {e}"
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: info[k] for k in info if k not in ("call_doc", "class_doc")}, ensure_ascii=False, indent=2))
    print(f"\n저장: {args.out}")


if __name__ == "__main__":
    main()
