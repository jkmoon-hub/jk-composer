"""YuE2 완성곡 후처리·품질 검사 실행 도구 (내 PC, 그래픽카드 불필요). 계산은 audio_post.py.

  품질 검사(폴더 안 audio.flac 전부, 점수 낮은 순):
    python yue2-post/post.py quality yue2-out/nightdrive [--out 품질.txt]
  한 곡 후처리:
    python yue2-post/post.py process 입력.flac 출력.wav --denoise 0.4 --lifter --naturalize 0.5 --master 참고곡.mp3 --normalize
    python yue2-post/post.py process 입력.flac 출력.wav --settings 설정.json   (Studio 처리 창과 같은 모양의 JSON)
  결과 폴더 전체 → 단계별 비교 청취 파일 + 처리 전후 품질표:
    python yue2-post/post.py compare --in yue2-out/nightdrive --out yue2-out/nightdrive-post [--songs 02-ocean-line/a,06-freeway/b] [--master 참고곡]
  결과 폴더 전체를 같은 설정으로 처리(청취용 mp3 + 보관용 wav):
    python yue2-post/post.py batch --in yue2-out/nightdrive --out yue2-out/nightdrive-final --denoise 0.4 --lifter --normalize

단계 순서는 Studio 와 같음: 잡음 제거 → 리프터 → 자연화 → 마스터링 → 피크 정규화.
"""
import argparse
import json
import re
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import audio_post as A  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

AUDIO_EXT = (".flac", ".wav", ".mp3", ".m4a", ".ogg")
NAMES = {"denoise": "잡음제거", "lifter": "리프터", "naturalize": "자연화", "master": "마스터링", "normalize": "정규화"}


def find_audio(paths):
    """파일 또는 폴더 → 음원 목록. 폴더면 YuE2 결과(audio.flac)를 우선, 없으면 모든 음원."""
    out = []
    for p in map(Path, paths):
        if p.is_file():
            out.append(p)
            continue
        flacs = sorted(p.rglob("audio.flac"))
        out += flacs if flacs else sorted(f for f in p.rglob("*") if f.suffix.lower() in AUDIO_EXT and not f.name.startswith("."))
    return out


def label(path, root=None):
    """yue2-out/x/02-ocean-line/a/audio.flac → 02-ocean-line/a"""
    p = Path(path)
    if p.name == "audio.flac":
        try:
            return p.parent.relative_to(root).as_posix() if root else f"{p.parent.parent.name}/{p.parent.name}"
        except ValueError:
            return f"{p.parent.parent.name}/{p.parent.name}"
    return p.name


def chain_from_args(a):
    d = {}
    if a.settings:
        d = json.loads(Path(a.settings).read_text(encoding="utf-8"))
        d = d.get("processing", d)
    if a.denoise is not None:
        d["denoise"] = {"strength": a.denoise}
    if a.lifter is not None:
        d["lifter"] = {"denoise_strength": a.lifter, "shimmer_reduction_db": a.shimmer, "hf_mix": a.hf_mix, "transient_boost": a.punch}
    if a.naturalize is not None:
        d["naturalize"] = {"amount": a.naturalize}
    if a.master:
        d["master"] = {"file": a.master}
    if a.normalize is not None:
        d["normalize"] = {"peak_clip": a.normalize}
    return A.Chain.from_dict(d)


def q_line(q):
    return (f"점수 {q['score']:.2f} (금속성 {q['metallic']:.2f}·끊김 {q['word_cuts']:.2f}·잡음 {q['noise']:.2f}) "
            f"고음 롤오프 {q['rolloff_hz'] / 1000:.1f}kHz, 급변 심함 {q['severe_cuts']}·중간 {q['moderate_cuts']}, 영교차 {q['zcr']:.3f}")


def score_checks(song_dir):
    """YuE2 결과 폴더의 기록으로 보는 불량: 최대 길이에서 잘림(result.json), 가사 구간을 악보에서 빠뜨림(score.abc)."""
    d = Path(song_dir)
    flags = []
    try:
        tr = json.loads((d / "result.json").read_text(encoding="utf-8")).get("truncated", {})
        if tr.get("abc"):
            flags.append("악보가 최대 길이에서 잘림")
        if tr.get("semantic"):
            flags.append("소리 단계가 최대 길이에서 잘림")
    except (OSError, ValueError):
        pass
    try:
        sys.path.insert(0, str(Path(__file__).parent.parent / "yue2-server"))
        from collections import Counter
        from yue2_ext import section_labels
        from run_batch import score_sections
        req = d / "job_request.json" if (d / "job_request.json").exists() else d / "request.json"
        lyrics = json.loads(req.read_text(encoding="utf-8")).get("lyrics", "")
        got = score_sections(d / "score.abc")
        if lyrics and got:
            want = Counter(section_labels(lyrics))
            have = Counter(section_labels("\n".join(f"[{g}]" for g in got)))
            short = [f"{k} {have[k]}/{n}" for k, n in want.items() if have[k] < n and k not in ("intro", "outro", "interlude")]
            if short:
                flags.append("악보에 빠진 구간: " + ", ".join(short))
    except Exception:
        pass
    return flags


def cmd_quality(a):
    files = find_audio(a.paths)
    root = Path(a.paths[0]) if len(a.paths) == 1 and Path(a.paths[0]).is_dir() else None
    rows = []
    for f in files:
        x, rate = A.read_audio(f)
        q, d = A.quality(x, rate), A.defects(x, rate)
        flags = (score_checks(f.parent) if f.name == "audio.flac" else []) + d["flags"]
        rows.append((label(f, root), q, d, flags))
        print(f"{label(f, root):40s} Studio점수 {q['score']:.2f}  {' / '.join(flags) or '이상 없음'}", flush=True)
    rows.sort(key=lambda r: (not r[3], r[1]["score"]))
    bad = sum(1 for r in rows if r[3])
    lines = [f"품질 검사 — {len(rows)}곡 중 확인 필요 {bad}곡 (확인 필요 먼저, 그다음 Studio 점수 낮은 순)", "",
             "[불량 검사] 악보 잘림·빠진 가사 구간(결과 기록), 곡 중간 무음·클리핑·끝이 뚝 끊김(소리) — 걸리면 '확인 필요'.",
             "[Studio 점수] 금속성 고음 40% + 끊긴 낱말 40% + 쉭 소리 20% (0~1, 높을수록 좋음). Studio 와 같은 계산이지만",
             "  우리 곡에서는 금속성·끊김 항목이 거의 늘 같은 값이라, 사실상 쉭 소리(영교차율) 차이로만 갈려요. 참고로만 보세요.", ""]
    for name, q, d, flags in rows:
        lines.append(f"{'확인 필요' if flags else '이상 없음'}  {name}  ({d['duration']:.0f}초, 평균 {d['rms_dbfs']:.1f}dBFS)")
        for fl in flags:
            lines.append("       ⚠ " + fl)
        lines.append("       Studio " + q_line(q))
    lines += ["", "※ 기계 검사예요. 소리 품질(음색·가창)은 들어서 판단해 주세요."]
    text = "\n".join(lines) + "\n"
    if a.out:
        Path(a.out).write_text(text, encoding="utf-8")
        print("→", a.out)
    if a.json:
        Path(a.json).write_text(json.dumps({r[0]: r[1] for r in rows}, ensure_ascii=False, indent=1), encoding="utf-8")


def cmd_process(a):
    chain = chain_from_args(a)
    if not chain.stages():
        sys.exit("처리 단계를 하나 이상 고르세요 (--denoise, --lifter, --naturalize, --master, --normalize, --settings)")
    t0 = time.time()
    x, rate = A.read_audio(a.input)
    q0 = A.quality(x, rate)
    y = A.run_chain(x, rate, chain, on_stage=lambda s: print("  ·", NAMES[s], flush=True))
    A.write_audio(a.output, y, rate)
    q1 = A.quality(y, rate)
    print(f"전: {q_line(q0)}\n후: {q_line(q1)}\n→ {a.output} ({time.time() - t0:.0f}초)")


def chorus_start(dirpath, dur, clip):
    """score.abc 에서 첫 후렴이 시작하는 보컬 마디 비율 × 길이 (yue2-listen.mjs 와 같은 어림)."""
    abc_path = Path(dirpath) / "score.abc"
    frac = 0.3
    if abc_path.exists():
        sec, voice, bars, at = "", "", 0, -1
        for raw in abc_path.read_text(encoding="utf-8").split("\n"):
            l = raw.strip()
            if l.startswith("%"):
                sec = l[1:].strip().lower()
                continue
            m = re.match(r"^V:\s*(\S+)", l)
            if m:
                voice = m.group(1)
                continue
            if voice != "Vocal" or not l or re.match(r"^[A-Z]:", l):
                continue
            if at < 0 and sec.startswith("chorus"):
                at = bars
            for tok in (t.strip() for t in l.split("|")):
                if tok:
                    z = re.match(r"^Z(\d*)$", tok)
                    bars += (int(z.group(1) or 1)) if z else 1
        if at >= 0 and bars:
            frac = at / bars
    return max(0.0, min(dur - clip, frac * dur - 1))


def clip_of(x, rate, start, clip):
    s = int(start * rate)
    seg = x[:, s:s + int(clip * rate)].copy()
    fi, fo = int(0.4 * rate), int(1.0 * rate)
    seg[:, :fi] *= np.linspace(0, 1, fi, dtype=np.float32)
    seg[:, -fo:] *= np.linspace(1, 0, fo, dtype=np.float32)
    return np.concatenate([seg, np.zeros((2, int(1.5 * rate)), np.float32)], axis=1)


BANDS = [("저음 ~200", 0, 200), ("중음 200~3k", 200, 3000), ("3~6k", 3000, 6000), ("금속성 6~10k", 6000, 10000),
         ("반짝임 10~14k", 10000, 14000), ("최고음 14k~", 14000, 24000)]


def band_db(x, rate):
    m = ((x[0] + x[1]) * 0.5).astype(np.float64)
    S = np.abs(np.fft.rfft(m)) ** 2
    f = np.fft.rfftfreq(len(m), 1 / rate)
    out = [10 * np.log10(S[(f >= lo) & (f < hi)].sum() + 1e-20) for _, lo, hi in BANDS]
    hop = rate // 10                      # 조용한 10% 구간의 8kHz 위 = 쉭 소리 바닥
    n = len(m) // hop
    fr = m[:n * hop].reshape(n, hop)
    lv = np.mean(fr ** 2, axis=1)
    q = fr[lv <= np.percentile(lv, 10)].ravel()
    Sq = np.abs(np.fft.rfft(q)) ** 2
    out.append(10 * np.log10(Sq[np.fft.rfftfreq(len(q), 1 / rate) > 8000].sum() + 1e-20))
    return np.array(out)


def band_line(b0, b1):
    names = [n for n, _, _ in BANDS] + ["조용한 곳 쉭"]
    return " · ".join(f"{n} {d:+.1f}" for n, d in zip(names, b1 - b0)) + " dB"


def loudness_match(y, ref):
    """비교 청취용: 처리본을 원본과 같은 RMS 로 맞춤(더 큰 소리가 더 좋게 들리는 착각 방지). 마스터링·정규화 비교에는 쓰지 않음."""
    r0, r1 = np.sqrt(np.mean(ref.astype(np.float64) ** 2)), np.sqrt(np.mean(y.astype(np.float64) ** 2))
    return A.keep_below(y * np.float32(r0 / r1), 0.999) if r1 > 1e-9 else y


def cmd_compare(a):
    """곡마다: 원본 → 각 단계 단독 → 전체 를 같은 후렴 구간으로 이어 붙인 비교 파일 + 처리 전후 품질표."""
    root = Path(a.inp)
    files = find_audio([root])
    if a.songs:
        want = set(a.songs.split(","))
        files = [f for f in files if label(f, root) in want]
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    stages = [("잡음제거", A.Chain(denoise=A.DenoiseSettings())), ("리프터", A.Chain(lifter=A.LifterSettings())),
              ("자연화", A.Chain(naturalize=A.NaturalizeSettings()))]
    full = A.Chain(denoise=A.DenoiseSettings(), lifter=A.LifterSettings(), naturalize=A.NaturalizeSettings(), normalize=10)
    if a.master:
        stages.append(("마스터링", A.Chain(master=a.master)))
        full.master = a.master
    stages.append(("전체", full))
    ref = None
    lines = [f"후처리 비교 청취 ({out.name})", "",
             "각 비교 파일 = 같은 후렴 구간을 순서대로: " + " → ".join(["원본"] + [s[0] for s in stages]) + f" (각 {a.clip:.0f}초, 사이 1.5초 쉼)",
             "잡음제거·리프터·자연화는 원본과 같은 음량으로 맞춰서 붙였어요(소리 크기 차이로 좋게 들리는 착각 방지).",
             "전체 = 잡음제거 0.4 + 리프터(게이트 0.3, 반짝임 -6dB) + 자연화 0.5 " + ("+ 마스터링 " if a.master else "") + "+ 피크 정규화 — 이건 음량도 바뀐 그대로예요.",
             "설정값은 모두 Studio 처리 창의 기본값.", ""]
    for f in files:
        name = label(f, root)
        t0 = time.time()
        x, rate = A.read_audio(f)
        if a.master and ref is None:
            ref, _ = A.read_audio(a.master, rate)
        dur = x.shape[1] / rate
        st = chorus_start(f.parent, dur, a.clip)
        q0 = A.quality(x, rate)
        b0 = band_db(x, rate)
        clips, qrows = [clip_of(x, rate, st, a.clip)], [("원본", q0, None)]
        safe = name.replace("/", "_")
        for sname, ch in stages:
            y = A.run_chain(x, rate, ch, reference=ref)
            qrows.append((sname, A.quality(y, rate), band_line(b0, band_db(y, rate))))
            yy = y if sname in ("마스터링", "전체") else loudness_match(y, x)
            clips.append(clip_of(yy, rate, st, a.clip))
            if sname == "전체":
                A.write_audio(out / f"{safe}_전체후처리.mp3", y, rate)
        A.write_audio(out / f"{safe}_원본.mp3", x, rate)
        cmp = f"비교_{safe}_후렴_{'-'.join(['원본'] + [s[0] for s in stages])}.mp3"
        A.write_audio(out / cmp, np.concatenate(clips, axis=1), rate)
        lines.append(f"[{name}]  {cmp}  (후렴 약 {st:.0f}초부터, Studio 점수 원본 {q0['score']:.2f})")
        for sname, q, bl in qrows[1:]:
            lines.append(f"  {sname:5s} 대역 변화: {bl}  (Studio 점수 {q['score']:.2f})")
        lines.append("")
        print(f"{name}: {', '.join(f'{s} {q['score']:.2f}' for s, q, _ in qrows)}  ({time.time() - t0:.0f}초)", flush=True)
    lines.append("※ 대역 변화 = 곡 전체 에너지 기준(음량 맞추기 전). 귀로 듣는 판단이 우선이에요.")
    (out / "목차.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("→", out)


def cmd_batch(a):
    chain = chain_from_args(a)
    if not chain.stages():
        sys.exit("처리 단계를 하나 이상 고르세요")
    root = Path(a.inp)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    ref = None
    lines = [f"후처리 결과 ({out.name})", "", "설정: " + json.dumps(chain.to_dict(), ensure_ascii=False), ""]
    for f in find_audio([root]):
        name = label(f, root)
        safe = name.replace("/", "_")
        x, rate = A.read_audio(f)
        if chain.master and ref is None:
            ref, _ = A.read_audio(chain.master, rate)
        y = A.run_chain(x, rate, chain, reference=ref)
        A.write_audio(out / f"{safe}.mp3", y, rate)
        if a.wav:
            A.write_audio(out / f"{safe}.wav", y, rate)
        q0, q1 = A.quality(x, rate), A.quality(y, rate)
        lines.append(f"{name}: 품질 {q0['score']:.2f} → {q1['score']:.2f}")
        print(lines[-1], flush=True)
    (out / "목차.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("→", out)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    def chain_opts(s):
        s.add_argument("--settings", help="Studio 처리 창 모양의 JSON 파일")
        s.add_argument("--denoise", type=float, nargs="?", const=0.4, help="잡음 제거 세기 0~1 (값 없이 쓰면 0.4)")
        s.add_argument("--lifter", type=float, nargs="?", const=0.3, help="리프터 쉭 게이트 0~1 (값 없이 쓰면 0.3)")
        s.add_argument("--shimmer", type=float, default=6.0, help="리프터 10~14kHz 반짝임 줄임 dB (기본 6)")
        s.add_argument("--hf-mix", type=float, default=0.0, help="리프터 잘린 고음 채우기 0~0.5 (기본 0)")
        s.add_argument("--punch", type=float, default=0.0, help="리프터 타악 강조 0~1 (기본 0)")
        s.add_argument("--naturalize", type=float, nargs="?", const=0.5, help="보컬 자연화 세기 0~1 (값 없이 쓰면 0.5)")
        s.add_argument("--master", help="마스터링 참고곡 파일")
        s.add_argument("--normalize", type=int, nargs="?", const=10, help="피크 정규화(백만 표본당 잘림 허용 수, 기본 10)")

    s = sub.add_parser("quality")
    s.add_argument("paths", nargs="+")
    s.add_argument("--out")
    s.add_argument("--json")
    s.set_defaults(fn=cmd_quality)
    s = sub.add_parser("process")
    s.add_argument("input")
    s.add_argument("output")
    chain_opts(s)
    s.set_defaults(fn=cmd_process)
    s = sub.add_parser("compare")
    s.add_argument("--in", dest="inp", required=True)
    s.add_argument("--out", required=True)
    s.add_argument("--songs")
    s.add_argument("--master")
    s.add_argument("--clip", type=float, default=18.0)
    s.set_defaults(fn=cmd_compare)
    s = sub.add_parser("batch")
    s.add_argument("--in", dest="inp", required=True)
    s.add_argument("--out", required=True)
    s.add_argument("--wav", action="store_true", help="보관용 24비트 wav 도 저장")
    chain_opts(s)
    s.set_defaults(fn=cmd_batch)
    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
