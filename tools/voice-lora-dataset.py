"""목소리 LoRA 학습 자료 만들기 — 사용자가 직접 부른 곡(mp3) + 가사(txt) → HOT-Step 학습용 폴더.

  python tools/voice-lora-dataset.py --src "D:/목소리학습" --out <폴더> [--trigger jkvoice]

만드는 것(곡마다): jkvoice-NN.mp3(원본 복사), jkvoice-NN.txt(구간 표시를 붙인 가사), jkvoice-NN.yue2.txt(한 문장 스타일),
그리고 dataset.json(원래 이름·BPM·구간 정보). 원본 폴더는 건드리지 않음.
구간 나누기는 사람이 가사를 읽고 정한 표(SECTIONS)를 따름 — 빈 줄로 나뉜 곡은 연 번호, 한 덩어리 곡은 줄 번호.
"""
import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np

# 곡 번호 → [(구간 이름, 시작, 끝)]  ("stanza" 는 빈 줄로 나뉜 연 번호, "line" 은 줄 번호, 1부터, 끝 포함)
SECTIONS = {
    1: ("stanza", [("Verse 1", 1, 2), ("Chorus", 3, 3), ("Verse 2", 4, 4), ("Chorus", 5, 5), ("Outro", 6, 6)]),
    2: ("stanza", [("Verse 1", 1, 3), ("Chorus", 4, 4), ("Verse 2", 5, 6), ("Chorus", 7, 7), ("Outro", 8, 8)]),
    3: ("line", [("Verse 1", 1, 4), ("Pre-Chorus", 5, 8), ("Chorus", 9, 14), ("Verse 2", 15, 18), ("Pre-Chorus", 19, 22),
                 ("Chorus", 23, 28), ("Bridge", 29, 32), ("Chorus", 33, 38)]),
    4: ("stanza", [("Chorus", 1, 1), ("Verse 1", 2, 2), ("Pre-Chorus", 3, 4), ("Chorus", 5, 6), ("Verse 2", 7, 7),
                   ("Pre-Chorus", 8, 9), ("Chorus", 10, 11), ("Bridge", 12, 12), ("Chorus", 13, 13)]),
    5: ("stanza", [("Verse 1", 1, 3), ("Chorus", 4, 5), ("Verse 2", 6, 8), ("Chorus", 9, 10), ("Chorus", 11, 11),
                   ("Bridge", 12, 13), ("Outro", 14, 14)]),
    6: ("stanza", [("Verse 1", 1, 4), ("Pre-Chorus", 5, 6), ("Chorus", 7, 8), ("Verse 2", 9, 10), ("Pre-Chorus", 11, 12),
                   ("Chorus", 13, 13), ("Bridge", 14, 14), ("Chorus", 15, 17)]),
    7: ("stanza", [("Verse 1", 1, 2), ("Pre-Chorus", 3, 3), ("Chorus", 4, 5), ("Pre-Chorus", 6, 6), ("Chorus", 7, 7),
                   ("Bridge", 8, 10), ("Chorus", 11, 12)]),
    8: ("line", [("Verse 1", 1, 6), ("Chorus", 7, 13), ("Verse 2", 14, 18), ("Chorus", 19, 24), ("Bridge", 25, 28),
                 ("Chorus", 29, 33)]),
    9: ("line", [("Chorus", 1, 10), ("Verse 1", 11, 18), ("Chorus", 19, 29), ("Verse 2", 30, 37), ("Outro", 38, 43)]),
    10: ("line", [("Verse 1", 1, 6), ("Chorus", 7, 10), ("Verse 2", 11, 16), ("Chorus", 17, 20), ("Bridge", 21, 23),
                  ("Chorus", 24, 27)]),
    11: ("line", [("Verse 1", 1, 4), ("Chorus", 5, 6), ("Verse 2", 7, 10), ("Chorus", 11, 12), ("Verse 3", 13, 16),
                  ("Outro", 17, 17)]),
}


def tag_lyrics(text, mode, plan):
    text = text.replace("\r\n", "\n").strip()
    if mode == "stanza":
        units = [[l.strip() for l in s.split("\n") if l.strip()] for s in re.split(r"\n\s*\n", text) if s.strip()]
    else:
        units = [[l.strip()] for l in text.split("\n") if l.strip()]
    covered = []
    out = []
    for name, a, b in plan:
        lines = [l for u in units[a - 1:b] for l in u]
        covered += list(range(a, b + 1))
        out.append(f"[{name}]\n" + "\n".join(lines))
    missing = sorted(set(range(1, len(units) + 1)) - set(covered))
    if missing or len(covered) != len(set(covered)):
        raise SystemExit(f"구간 표가 가사와 맞지 않음: 빠짐 {missing}, 겹침 {len(covered) - len(set(covered))}")
    return "\n\n".join(out) + "\n"


def read_mono(path, rate=22050):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(rate), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<f4"), rate


def estimate_bpm(x, rate):
    """스펙트럼 변화(onset) 세기의 자기상관으로 템포 어림 — 60~180 BPM, 120 근처를 약간 선호."""
    n, hop = 2048, 512
    win = np.hanning(n)
    fr = np.lib.stride_tricks.sliding_window_view(x, n)[::hop] * win
    mag = np.log1p(np.abs(np.fft.rfft(fr, axis=1)))
    onset = np.maximum(np.diff(mag, axis=0), 0).sum(axis=1)
    onset = onset - onset.mean()
    ac = np.correlate(onset, onset, "full")[len(onset) - 1:]
    fps = rate / hop
    lags = np.arange(len(ac))
    bpm = 60 * fps / np.maximum(lags, 1)
    ok = (bpm >= 60) & (bpm <= 180)
    weight = np.exp(-0.5 * (np.log2(bpm / 120) / 0.9) ** 2)
    i = int(np.argmax(np.where(ok, ac * weight, -np.inf)))
    return round(float(bpm[i]))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--src", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--trigger", default="jkvoice")
    p.add_argument("--gender", choices=["", "female", "male"], default="", help="스타일 문장에 넣을 보컬 성별(빈칸이면 안 넣음)")
    a = p.parse_args()
    src, out = Path(a.src), Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    meta = []
    for i, (mode, plan) in SECTIONS.items():
        stem = f"{a.trigger}-{i:02d}"
        mp3 = src / f"노래{i}.mp3"
        lyr = tag_lyrics((src / f"노래{i}.txt").read_text(encoding="utf-8"), mode, plan)
        shutil.copy2(mp3, out / f"{stem}.mp3")
        # 가사 파일은 HOT-Step(Side-Step) 형식으로: 'caption:'·'language:' 다음 'lyrics:' 아래에 가사.
        # 가사만 있는 txt 는 학습기 화면에선 보이지만 YuE2 캐시 단계가 가사로 읽지 않음(0/11 → 이 형식으로 11/11).
        x, rate = read_mono(mp3)
        bpm = estimate_bpm(x, rate)
        en = sum(1 for l in lyr.split("\n") if re.search("[A-Za-z]{3}", l) and not l.startswith("["))
        lang = "Korean and English" if en >= 4 else "Korean"
        # 한 문장 스타일(언어, 장르, 보컬, 악기, 분위기, 제작, BPM 순서). 장르·악기는 귀로 확인하지 못해 넓게 씀.
        # BPM 은 어림값이 두 배·반으로 틀리는 곡이 있어(발라드) 문장에 넣지 않고 dataset.json 에만 참고로 남김.
        # 트리거 단어는 HOT-Step 준비 단계가 문장 앞에 붙이므로(데이터셋 customTag) 여기엔 넣지 않음.
        vocal = f"{a.gender} solo vocal" if a.gender else "solo vocal"
        caption = f"{lang}, Korean pop, {vocal} cover performance, backing track accompaniment, emotional"
        (out / f"{stem}.yue2.txt").write_text(caption + "\n", encoding="utf-8")
        (out / f"{stem}.txt").write_text(f"caption: {caption}\nlanguage: ko\nlyrics:\n{lyr}", encoding="utf-8", newline="\n")
        meta.append({"stem": stem, "source": mp3.name, "lyrics_source": f"노래{i}.txt", "bpm": bpm, "language": lang,
                     "sections": [s[0] for s in plan], "seconds": round(len(x) / rate, 1)})
        print(stem, bpm, "BPM", lang, len(plan), "구간")
    (out / "dataset.json").write_text(json.dumps({"trigger": a.trigger, "songs": meta}, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
