"""곡별로 여러 목소리의 '변환 후' 같은 구간을 이어 붙인 비교 파일.

  python tools/voice-compare.py <들을 폴더1> [<들을 폴더2> ...] --out <폴더> [--clip 40:65] [--rename s2611=f_emotional_v2]
들을 폴더 안의 <곡>_<목소리>_후.mp3 (rvc-mix.py 결과, 이미 -14 LUFS)를 읽어 목소리비교_<곡>.mp3 + 목소리비교_목차.txt.
"""
import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "yue2-post"))
import audio_post as ap_  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
SR = 44100
KO = {"m_power": "남자 파워풀", "m_husky": "남자 허스키", "f_emotional_v1": "여자 감성 v1", "f_sorrow": "여자 애절", "f_emotional_v2": "여자 감성 v2"}
ORDER = ["f_emotional_v2", "f_emotional_v1", "f_sorrow", "m_power", "m_husky"]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("dirs", nargs="+")
    p.add_argument("--out", required=True)
    p.add_argument("--clip", default="40:65")
    p.add_argument("--rename", nargs="*", default=[])
    p.add_argument("--title", default="목소리 비교 — 같은 곡, 같은 구간을 목소리별 '변환 후(사장님 목소리)'로 이어 붙임")
    a = p.parse_args()
    ren = dict(r.split("=", 1) for r in a.rename)
    c0, c1 = map(float, a.clip.split(":"))
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    songs = {}
    for d in a.dirs:
        for f in sorted(Path(d).glob("*_후.mp3")):
            song, voice = f.stem[:-2].split("_", 1)
            voice = ren.get(voice, voice)
            if voice in KO:
                songs.setdefault(song, {})[voice] = f
    gap = np.zeros((2, int(1.5 * SR)), np.float32)
    toc = [a.title, f"구간 {int(c0)}~{int(c1)}초, 사이 1.5초 쉼", ""]
    for song, vs in sorted(songs.items()):
        parts, t, idx = [], 0.0, []
        for v in sorted(vs, key=ORDER.index):
            x, _ = ap_.read_audio(vs[v], SR)
            s = x[:, int(c0 * SR): int(c1 * SR)].copy()
            f = int(0.3 * SR)
            s[:, :f] *= np.linspace(0, 1, f)
            s[:, -SR:] *= np.linspace(1, 0, SR)
            idx.append(f"  {int(t // 60)}:{int(t % 60):02d}  {KO[v]}")
            parts += [s, gap]
            t += (s.shape[1] + gap.shape[1]) / SR
        ap_.write_audio(out / f"목소리비교_{song}.mp3", np.concatenate(parts, 1), SR)
        toc += [f"목소리비교_{song}.mp3"] + idx + [""]
        print("완료", song, flush=True)
    (out / "목소리비교_목차.txt").write_text("\n".join(toc) + "\n", encoding="utf-8")
    print("\n".join(toc))


if __name__ == "__main__":
    main()
