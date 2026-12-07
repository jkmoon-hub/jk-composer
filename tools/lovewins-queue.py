"""러브윈즈 시험(2026-11-15): 사장님 녹음에서 뽑은 악보 + 킵한 목소리 5개 → 요청 10개.

  python tools/lovewins-queue.py <악보.abc> <원래 가사 파일> <새 가사 파일> --out yue2-queue-lovewins

- lovewins/<목소리>  : 녹음에서 부른 가사(녹음이 짧게 부른 판이라 그 부분만, 구간을 악보에 맞춤)
- dawnline/<목소리>  : 같은 멜로디에 새로 쓴 가사(음절 수를 줄마다 맞춤)
- 악보는 녹음 키 그대로(기본). 2026-11-15 첫 시험은 여자 목소리만 +5반음 올렸는데, 러브윈즈는 원래 여자 키 노래라
  너무 높아져 고음이 뭉개지고, 변환 때 보컬만 내려 반주와 키가 어긋났음 → --female-shift 기본 0.
  시드는 모두 같게.
개인 시험용: 원곡의 멜로디·가사를 쓰므로 공개하지 않는다.
"""
import argparse
import importlib.util
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("abct", HERE / "abc-transpose.py")
abct = importlib.util.module_from_spec(spec)
spec.loader.exec_module(abct)

VOICES = [  # 이름, 트리거, 성별, 짧은 이름
    ("jkvoice-male-power", "jkvoice", "male", "m_power"),
    ("jkvoice-male-husky", "jkvoice", "male", "m_husky"),
    ("jkvoice-female-emotional", "jkvoice", "female", "f_emotional_v1"),
    ("jkvoicef-female-sorrow", "jkvoicef", "female", "f_sorrow"),
    ("jkvoicef-female-emotional", "jkvoicef", "female", "f_emotional_v2"),
]
SEED = 2611


def clean_abc(t):
    # 끝의 빈 마디(줄 안 조표 바꿈 [K:C] 만 있는 덩어리)는 뺀다
    t = re.sub(r"V: Vocal\nz\[K:[^\]]*\][^\n]*\nV: Ins\nz\[K:[^\]]*\][^\n]*\n?$", "", t.rstrip("\n") + "\n")
    return t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("abc")
    ap.add_argument("lyrics_orig")
    ap.add_argument("lyrics_new")
    ap.add_argument("--out", default="yue2-queue-lovewins")
    ap.add_argument("--female-shift", type=int, default=0, help="여자 목소리 악보 올림(반음). 원래 남자 키 노래일 때만 +5 등")
    a = ap.parse_args()
    abc = clean_abc(Path(a.abc).read_text(encoding="utf-8"))
    abc_f = abct.transpose(abc, a.female_shift) if a.female_shift else abc
    lyr = {"lovewins": Path(a.lyrics_orig).read_text(encoding="utf-8").strip() + "\n",
           "dawnline": Path(a.lyrics_new).read_text(encoding="utf-8").strip() + "\n"}
    n = 0
    for song, text in lyr.items():
        for name, trig, gender, short in VOICES:
            style = (f"{trig}, Korean, Korean pop, {gender} solo vocal cover performance, backing track accompaniment, emotional, "
                     f"piano ballad with strings, 3/4 waltz feel, 76 BPM")
            req = {"id": f"{song}-{short}", "style": style, "lyrics": text, "cot": "melody", "seed": SEED,
                   "abc": abc_f if gender == "female" else abc, "voice": name,
                   "note": f"female: 악보 {a.female_shift:+d}반음" if gender == "female" and a.female_shift else "악보 원래 키"}
            d = Path(a.out) / song / short
            d.mkdir(parents=True, exist_ok=True)
            (d / "request.json").write_text(json.dumps(req, ensure_ascii=False, indent=1), encoding="utf-8")
            n += 1
    print("요청", n, "개 ->", a.out)


if __name__ == "__main__":
    main()
