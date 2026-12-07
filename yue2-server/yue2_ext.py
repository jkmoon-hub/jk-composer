"""YuE2 Studio 기능을 우리 파이썬 엔진(yue2_infer 0.1.5)에 붙인다 — 하모니 + LoRA.

출처(둘 다 MIT 라이선스, 파이썬으로 다시 씀):
  - 하모니:  yue2.cpp src/harmony.h (timoncool/yue2.cpp 46a0c91) + YuE2 Studio harmony.rs·phrasing.rs(가사 구간 이름)
  - LoRA:   yue2.cpp src/adapter.h 의 합치기 규칙  W += s * (alpha / rank) * B @ A

하모니 = 엔진이 악보(ABC)를 쓰는 동안, 다음 글자(토큰)를 고르기 직전 확률(logits)을 고친다.
  strength          최근에 많이 나온 코드일수록 덜 고르게(한 진행만 맴도는 것 방지), 0~64
  window            '최근'으로 기억하는 코드 바뀜 수, 기본 16
  hold_limit        같은 근음 코드를 연달아 공짜로 쓸 수 있는 횟수, 기본 8 (0 = 제한 없음)
  outside_bonus     조성 밖 근음으로 가는 코드에 가산점(가끔 색다른 코드), 0~20
  outside_limit     조성 밖 코드 비율이 이만큼 넘으면 가산점 멈춤, 기본 0.25
  section_strength  구간이 바로 앞 구간과 같은 코드로 시작하지 않게, 0~64
  section_open      시작 코드 몇 개를 비교할지, 기본 4
  follow_lyrics     가사의 [Verse]·[Pre-Chorus]… 순서대로 악보 구간을 다 쓰게 강제(다 쓰기 전엔 못 끝냄)
  follow            (직접 지정) 구간 이름 목록
  progressions      구간별 코드 진행 지정 {"chorus": ["Dmaj7","C#m7","F#m7","Em7"], "*": [...]}
LoRA = 모델 가중치에 작은 차이(저랭크 행렬)를 더해 작곡(ar)·음향(nar) 성향을 바꾼다.
"""
from __future__ import annotations

import json
import os
import re
import urllib.request
from pathlib import Path

# ════════════════════════════════════════════════════════════ 하모니
FOLLOW_BOOST = 50.0          # 구간 이름 강제·금지에 쓰는 점수(로짓)
FOLLOW_LAST_CHORDS = 4       # 마지막 구간이 끝나기 전 필요한 코드 수
# 우리 추가 규칙: 마지막 구간에 코드 기호가 없어도(예: 아웃트로를 쉼표·음표로만 씀) 이만큼 쓰면 끝낼 수 있게 함.
# 원래 규칙만 있으면 끝을 막아 악보가 최대 길이(4096 토큰)까지 이상한 마디로 늘어남(2026-11-14 Shine 시험에서 확인).
FOLLOW_LAST_TOKENS = 300

# Studio sections.rs 의 구간 이름(SheetSage2 라벨). 목록에 없는 태그는 verse 로 본다.
SECTION_TAGS = ["intro", "verse", "pre-chorus", "chorus", "post-chorus", "bridge", "outro", "rap", "interlude",
                "instrumental", "solo", "fade-out", "pre-outro", "loop", "intro and verse", "pre-chorus and chorus",
                "verse and pre-chorus", "theme", "development", "variation", "irregular", "preshot", "silence"]
ALIASES = {"prechorus": "pre-chorus", "pre chorus": "pre-chorus", "post chorus": "post-chorus", "hook": "chorus", "refrain": "chorus"}


def label_of(tag: str) -> str:
    """가사 태그 → 악보 구간 이름. '[Verse 2]'→verse, '[Hook]'→chorus, 모르는 태그→verse (Studio phrasing.rs)."""
    clean = " ".join(tag.lower().replace("_", " ").split())
    clean = re.sub(r"[\s\d:.#-]+$", "", clean)
    clean = ALIASES.get(clean, clean)
    return clean if clean in SECTION_TAGS else "verse"


def section_labels(lyrics: str) -> list[str]:
    """가사의 구간 순서(빈 구간 태그도 하나로 침). 태그 전 가사 줄은 verse."""
    out = []
    for raw in lyrics.splitlines():
        line = raw.strip()
        if not line:
            continue
        m = re.fullmatch(r"\[\s*([^\]]*?)\s*\]", line)
        if m:
            out.append(label_of(m.group(1)))
            continue
        if not re.search(r"[^\W\d_]", line):     # 글자 없는 줄은 부르지 않음
            continue
        if not out:
            out.append("verse")
    return out


def section_name_valid(name: str) -> bool:
    if not name or len(name) > 64 or not name[0].isalpha():
        return False
    return all(c.isalnum() or c in "_- " for c in name) and not name.endswith(" ")


NATURAL = {"A": 9, "B": 11, "C": 0, "D": 2, "E": 4, "F": 5, "G": 7}


def chord_root(symbol: str) -> int:
    if not symbol or symbol[0] not in NATURAL:
        return -1
    pc = NATURAL[symbol[0]]
    if len(symbol) > 1 and symbol[1] == "#":
        pc += 1
    elif len(symbol) > 1 and symbol[1] == "b":
        pc += 11
    return pc % 12


class HarmonyConfig:
    def __init__(self, d: dict, lyrics: str = ""):
        g = lambda k, dv: d.get(k, dv) if d.get(k) is not None else dv
        self.strength = float(g("strength", 0.0))
        self.window = int(g("window", 16))
        self.hold_limit = int(g("hold_limit", 8))
        self.by_root = g("identity", "root") != "spelling"
        self.outside_bonus = float(g("outside_bonus", 0.0))
        self.outside_limit = float(g("outside_limit", 0.25))
        self.section_strength = float(g("section_strength", 0.0))
        self.section_open = int(g("section_open", 4))
        follow = d.get("follow") or []
        if not follow and d.get("follow_lyrics"):
            follow = section_labels(lyrics)
        self.follow = [str(x).lower() for x in follow]
        prog = d.get("progressions") or {}
        if isinstance(prog, dict):
            prog = list(prog.items())
        self.progressions = [(str(k).lower(), [str(c) for c in v]) for k, v in prog]
        self.validate()

    def validate(self):
        ok = (0 <= self.strength <= 64 and 1 <= self.window <= 512 and 0 <= self.hold_limit <= 64 and 0 <= self.outside_bonus <= 20
              and 0 <= self.outside_limit <= 1 and 0 <= self.section_strength <= 64 and 1 <= self.section_open <= 16 and len(self.follow) <= 64)
        if not ok:
            raise ValueError("harmony 값이 범위를 벗어났어요 (strength 0~64, window 1~512, hold_limit 0~64, outside_bonus 0~20, section_strength 0~64)")
        for n in self.follow:
            if not section_name_valid(n):
                raise ValueError(f"harmony follow 구간 이름이 올바르지 않아요: {n!r}")
        for name, chords in self.progressions:
            if name != "*" and not section_name_valid(name):
                raise ValueError(f"harmony progressions 구간 이름이 올바르지 않아요: {name!r}")
            if not chords or len(chords) > 64 or any(not c or len(c) > 24 or c[0] not in "ABCDEFG" or '"' in c or "\n" in c for c in chords):
                raise ValueError(f"harmony progressions 코드가 올바르지 않아요: {name}: {chords}")

    def chords(self):
        return self.strength > 0 or self.outside_bonus > 0 or self.section_strength > 0

    def active(self):
        return self.chords() or bool(self.follow) or bool(self.progressions)

    def to_dict(self):
        return {"strength": self.strength, "window": self.window, "hold_limit": self.hold_limit, "identity": "root" if self.by_root else "spelling",
                "outside_bonus": self.outside_bonus, "outside_limit": self.outside_limit, "section_strength": self.section_strength,
                "section_open": self.section_open, "follow": self.follow, "progressions": dict(self.progressions)}


class Cursor:
    """지금 쓰는 줄과 열려 있는 코드 기호("Bm7…)의 위치. V: name="…" 같은 필드 줄의 따옴표는 코드가 아님."""
    __slots__ = ("line_len", "line0", "field", "inside", "partial")

    def __init__(self):
        self.line_len, self.line0, self.field, self.inside, self.partial = 0, "", False, False, ""

    def copy(self):
        c = Cursor()
        c.line_len, c.line0, c.field, c.inside, c.partial = self.line_len, self.line0, self.field, self.inside, self.partial
        return c

    def walk(self, text: str, closed: list):
        for ch in text:
            if ch == "\n":
                self.line_len, self.field, self.inside, self.partial = 0, False, False, ""
                continue
            if self.inside:
                if ch == '"':
                    closed.append(self.partial)
                    self.inside, self.partial = False, ""
                else:
                    self.partial += ch
            elif ch == '"' and not self.field:
                self.inside = True
            if self.line_len == 0:
                self.line0 = ch
            elif self.line_len == 1:
                self.field = ch == ":" and self.line0.isascii() and self.line0.isalpha()
            self.line_len += 1


def key_scale(head: str) -> int:
    """끝난 K: 줄의 조성 → 음계 음(비트), 없으면 -1."""
    for line in head.split("\n")[:-1]:
        if line.startswith("K:"):
            k = line[2:].lstrip(" ")
            root = chord_root(k[:2])
            if root >= 0:
                k = k[2:] if len(k) > 1 and k[1] in "#b" else k[1:]
                minor = k.startswith("m") and not k.startswith("ma")
                steps = (0, 2, 3, 5, 7, 8, 10) if minor else (0, 2, 4, 5, 7, 9, 11)
                bits = 0
                for s in steps:
                    bits |= 1 << ((root + s) % 12)
                return bits
    return -1


def section_line(line: str) -> bool:
    if not line.startswith("%"):
        return False
    return section_name_valid(line[1:].strip(" "))


class HarmonyState:
    def __init__(self):
        self.seen = 0
        self.cursor = Cursor()
        self.line = ""
        self.head = ""
        self.scale = -1
        self.changes: list[str] = []
        self.last_root = -1
        self.held = 0
        self.section_count = 0
        self.section_chords = 0
        self.section_tokens = 0               # 마지막 '% 구간' 줄 뒤로 쓴 토큰 수
        self.section_name = ""
        self.opening: list[int] = []
        self.previous: list[int] = []
        self.spelling: dict[str, list[int]] = {}
        self.written: list[str] = []          # 기록용: 실제로 쓴 구간 이름들
        self.boosts = 0                       # 기록용: 조정이 일어난 걸음 수


class Harmony:
    """악보 단계 확률 조정기. texts = 일반 토큰(0..EOD-1)의 바이트 문자열(latin-1 로 1:1)."""

    def __init__(self, cfg: HarmonyConfig, texts: list[str], by_first: dict, end_id: int):
        self.cfg, self.texts, self.by_first, self.end = cfg, texts, by_first, end_id
        self.chord_starts = [i for i, t in enumerate(texts) if len(t) >= 2 and t[0] == '"' and chord_root(t[1:3]) >= 0]
        self.st = HarmonyState()

    def ident(self, symbol):
        return str(chord_root(symbol)) if self.cfg.by_root else symbol

    # ── 읽기
    def feed(self, tokens):
        h, st = self.cfg, self.st
        for k in range(st.seen, len(tokens)):
            tid = tokens[k]
            if tid < 0 or tid >= len(self.texts):
                continue
            text = self.texts[tid]
            st.section_tokens += 1
            if h.by_root and st.scale < 0:
                st.head += text
                st.scale = key_scale(st.head)
                if st.scale >= 0:
                    st.head = ""
            for ch in text:
                if ch != "\n":
                    st.line += ch
                    continue
                if section_line(st.line):
                    st.previous = st.opening
                    st.opening = []
                    st.section_count += 1
                    st.section_chords = 0
                    st.section_tokens = 0
                    st.section_name = st.line[1:].strip(" ").lower()
                    st.written.append(st.section_name)
                st.line = ""
            closed = []
            st.cursor.walk(text, closed)
            for symbol in closed:
                root = chord_root(symbol)
                if root < 0:
                    continue
                st.section_chords += 1
                if len(st.opening) < h.section_open and (not st.opening or st.opening[-1] != root):
                    st.opening.append(root)
                if root == st.last_root:
                    st.held += 1
                else:
                    st.last_root, st.held = root, 1
                ident = self.ident(symbol)
                if not st.changes or st.changes[-1] != ident:
                    st.changes.append(ident)
                    if len(st.changes) > h.window:
                        st.changes.pop(0)
        st.seen = len(tokens)

    # ── 비용 계산
    def share(self, pred):
        ch = self.st.changes
        return sum(1 for c in ch if pred(c)) / len(ch)

    def hold(self, root):
        h, st = self.cfg, self.st
        if h.hold_limit <= 0 or root != st.last_root or st.held < h.hold_limit:
            return 0.0
        return h.strength * 0.25 * (st.held - h.hold_limit + 1)

    def section(self, root):
        h, st = self.cfg, self.st
        if h.section_strength <= 0 or not st.previous:
            return 0.0
        place = len(st.opening)
        if st.opening and root == st.opening[-1]:
            return 0.0
        if place < len(st.previous) and place < h.section_open and root == st.previous[place]:
            return h.section_strength
        return 0.0

    def outside(self, root):
        h, st = self.cfg, self.st
        if h.outside_bonus <= 0 or not h.by_root or st.scale < 0 or (st.scale >> root & 1):
            return 0.0
        out = self.share(lambda c: not (st.scale >> int(c) & 1))
        return -h.outside_bonus if out < h.outside_limit else 0.0

    def cost(self, text):
        h, st = self.cfg, self.st
        before, inside = st.cursor.partial, st.cursor.inside
        if not inside and '"' not in text:
            return 0.0
        nxt = st.cursor.copy()
        closed = []
        nxt.walk(text, closed)
        current = st.changes[-1]
        symbol = closed[0] if closed else (nxt.partial if nxt.inside else "")
        root = chord_root(symbol)
        if h.by_root:
            if root < 0 or (inside and len(before) >= 2):
                return 0.0
            sec = self.section(root)
            ident = str(root)
            if ident == current:
                return self.hold(root) + sec
            return h.strength * self.share(lambda c: c == ident) + self.outside(root) + sec
        cost = 0.0
        for done in closed:
            if chord_root(done) >= 0 and done != current:
                cost += self.share(lambda c, d=done: c == d)
        if not closed and nxt.inside and root >= 0 and not current.startswith(symbol):
            cost += self.share(lambda c: c != current and c.startswith(symbol))
        cost *= h.strength
        if root >= 0 and (not inside or len(before) <= 1):
            cost += self.hold(root) + self.section(root)
        return cost

    def spell(self, remaining):
        """remaining 의 앞부분이 될 수 있는 토큰들"""
        st = self.st
        if remaining in st.spelling:
            return st.spelling[remaining]
        ids = [i for i in self.by_first.get(remaining[:1], ()) if remaining.startswith(self.texts[i])] if remaining else []
        st.spelling[remaining] = ids
        return ids

    def follow_costs(self, top, costs):
        wanted, st = self.cfg.follow, self.st
        listed = st.section_count < len(wanted)
        line = st.line
        if not line:
            if not listed:
                for i in top:
                    if self.texts[i].startswith("%"):
                        costs.append((i, FOLLOW_BOOST))
        elif line[0] == "%" and not line.startswith("%%") and listed:
            target, content = " " + wanted[st.section_count], line[1:]
            if target.startswith(content):
                for i in self.spell(target[len(content):] + "\n"):
                    costs.append((i, -FOLLOW_BOOST))
        if self.end >= 0 and (listed or (st.section_chords < FOLLOW_LAST_CHORDS and st.section_tokens < FOLLOW_LAST_TOKENS)):
            costs.append((self.end, FOLLOW_BOOST))

    def wanted_progression(self):
        anyp = None
        for name, chords in self.cfg.progressions:
            if name == self.st.section_name:
                return chords
            if name == "*":
                anyp = chords
        return anyp

    def progress_costs(self, top, costs):
        wanted = self.wanted_progression()
        if not wanted:
            return
        st = self.st
        nxt_chord = lambda ahead: wanted[(st.section_chords + ahead) % len(wanted)]
        is_chord = lambda s: bool(s) and s[0] in "ABCDEFG"
        cur = st.cursor
        if cur.inside:
            if cur.partial and not is_chord(cur.partial):
                return
            target = nxt_chord(0) + '"'
            if target.startswith(cur.partial):
                for i in self.spell(target[len(cur.partial):]):
                    costs.append((i, -FOLLOW_BOOST))
            return
        for i in top:
            text = self.texts[i]
            if '"' not in text:
                continue
            nx = cur.copy()
            closed = []
            nx.walk(text, closed)
            ahead, fits = 0, True
            for symbol in closed:
                if not is_chord(symbol):
                    continue
                if symbol != nxt_chord(ahead):
                    fits = False
                    break
                ahead += 1
            if fits and nx.inside and is_chord(nx.partial):
                fits = nxt_chord(ahead).startswith(nx.partial)
            if not fits:
                costs.append((i, FOLLOW_BOOST))

    def adjust(self, logits, history, top_k):
        """logits [1,V] (torch) → 고친 logits (변화 없으면 그대로)."""
        import torch
        h, st = self.cfg, self.st
        self.feed(history)
        chords = h.chords() and bool(st.changes)
        if not chords and not h.follow and not h.progressions:
            return logits
        count = len(self.texts)
        n = min(max(top_k, 64), count)
        top = logits[0, :count].float().topk(n).indices.tolist()
        costs = []
        if chords:
            scored = top
            if h.outside_bonus > 0 and not st.cursor.inside and any('"' in self.texts[i] for i in top):
                scored = sorted(set(top) | set(self.chord_starts))
            for i in scored:
                c = self.cost(self.texts[i])
                if c != 0.0:
                    costs.append((i, c))
        if h.follow:
            self.follow_costs(top, costs)
        if h.progressions:
            self.progress_costs(top, costs)
        if not costs:
            return logits
        st.boosts += 1
        out = logits.float().clone()
        idx = torch.tensor([c[0] for c in costs], device=out.device)
        val = torch.tensor([c[1] for c in costs], device=out.device, dtype=out.dtype)
        out[0].index_add_(0, idx, -val)
        return out.to(logits.dtype)


# ── 엔진에 끼우기
_TEXTS = None
_ACTIVE = {"cfg": None, "harm": None, "report": None}


def token_texts(tokenizer):
    """일반 토큰 151,643개의 바이트 글자(캐시)."""
    global _TEXTS
    if _TEXTS is None:
        enc = tokenizer._enc
        from yue2.protocol import EOD
        texts = [enc.decode_single_token_bytes(i).decode("latin-1") for i in range(EOD)]
        by_first = {}
        for i, t in enumerate(texts):
            if t:
                by_first.setdefault(t[0], []).append(i)
        _TEXTS = (texts, by_first)
    return _TEXTS


def install_harmony(pipe):
    """yue2.sampling.distribution 을 감싸서, 악보 단계에서만 하모니 조정을 넣는다(한 번만)."""
    import yue2.sampling as S
    if getattr(S, "_jk_harmony", False):
        return
    from yue2.protocol import ABC_END
    original = S.distribution

    def distribution(logits, sampling, history, step, phase, legacy_off=False):
        cfg = _ACTIVE["cfg"]
        if phase == "abc" and cfg is not None:
            if step == 0 or _ACTIVE["harm"] is None:
                texts, by_first = token_texts(pipe.tokenizer)
                _ACTIVE["harm"] = Harmony(cfg, texts, by_first, ABC_END)
            logits = _ACTIVE["harm"].adjust(logits, history, sampling.top_k)
        return original(logits, sampling, history, step, phase, legacy_off)

    S.distribution = distribution
    S._jk_harmony = True


def set_harmony(cfg: HarmonyConfig | None):
    _ACTIVE["cfg"] = cfg if (cfg is not None and cfg.active()) else None
    _ACTIVE["harm"] = None


def harmony_report():
    hm = _ACTIVE["harm"]
    if hm is None:
        return None
    return {"sections_written": hm.st.written, "adjusted_steps": hm.st.boosts}


# ════════════════════════════════════════════════════════════ LoRA
CATALOG = Path(__file__).with_name("adapter-catalog.json")
ADAPTER_DIR = Path(os.environ.get("YUE2_ADAPTERS", "/workspace/adapters"))


VOICES = Path(__file__).with_name("voices.json")


def voice_adapters(name: str, ar: float | None = None, nar: float | None = None) -> list:
    """voices.json 의 목소리 이름 → adapters 목록. 파일은 ADAPTER_DIR/voices/ 에 두고 올린다(작업 묶음에 함께)."""
    reg = json.loads(VOICES.read_text(encoding="utf-8"))
    v = next((x for x in reg["voices"] if x["name"] == name), None)
    if not v:
        raise ValueError(f"목소리를 찾지 못했어요: {name} (voices.json: {[x['name'] for x in reg['voices']]})")
    d = ADAPTER_DIR / "voices"
    out = [{"id": "yue2-companion-v9", "scales": {"nar": 1.0}}] if v.get("companion", True) else []
    out.append({"file": str(d / v["nar"]), "scales": {"nar": float(nar if nar is not None else v.get("nar_scale", 1.0))}})
    ar_s = float(ar if ar is not None else v.get("ar_scale", 0.6))
    if ar_s:
        out.append({"file": str(d / v["ar"]), "scales": {"ar": ar_s}})
    return out


def resolve_adapter(spec: dict) -> Path:
    """{"id": "yue2-slider-kpop"} 또는 {"file": "경로"} 또는 {"url": "..."} → 내려받은 safetensors 경로."""
    if spec.get("file"):
        return Path(spec["file"])
    url = spec.get("url")
    if not url:
        cat = json.loads(CATALOG.read_text(encoding="utf-8"))
        item = next((a for a in cat["adapters"] if a["id"] == spec.get("id")), None)
        if not item:
            raise ValueError(f"LoRA 를 찾지 못했어요: {spec.get('id')} (adapter-catalog.json 에 없음)")
        url = item["files"][0]["url"]
    ADAPTER_DIR.mkdir(parents=True, exist_ok=True)
    dest = ADAPTER_DIR / (spec.get("id") or "adapter") / url.rsplit("/", 1)[-1]
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".part")
        print(f"[LoRA] 내려받기 {url}", flush=True)
        urllib.request.urlretrieve(url, tmp)
        tmp.rename(dest)
    return dest


def _module_key(key: str):
    """텐서 이름 → (모듈 경로, 역할 A/B/alpha) 또는 None"""
    roles = ((".lora_down.weight", "A"), (".lora_A.weight", "A"), (".lora_A.default.weight", "A"), (".lora_up.weight", "B"),
             (".lora_B.weight", "B"), (".lora_B.default.weight", "B"), (".lora_A", "A"), (".lora_B", "B"), (".lora_down", "A"),
             (".lora_up", "B"), (".lora_alpha", "alpha"), (".alpha", "alpha"))
    for suf, role in roles:
        if key.endswith(suf):
            mod = key[: -len(suf)]
            break
    else:
        return None
    if mod.startswith("adapters."):                  # 슬라이더: adapters.model-layers-0-self_attn-q_proj
        mod = mod[len("adapters."):].replace("-", ".")
    m = re.match(r"^yue2\.blk\.(\d+)\.(nar_)?(attn_q|attn_k|attn_v|attn_output|ffn_gate|ffn_up|ffn_down)$", mod)
    if m:                                            # HOT-Step·yue2.cpp 학습 결과(native_split_v1): yue2.blk.N.nar_attn_q
        n, nar, part = m.group(1), m.group(2) or "", m.group(3)
        sub = {"attn_q": "self_attn.q_proj", "attn_k": "self_attn.k_proj", "attn_v": "self_attn.v_proj",
               "attn_output": "self_attn.o_proj", "ffn_gate": "mlp.gate_proj", "ffn_up": "mlp.up_proj",
               "ffn_down": "mlp.down_proj"}[part]
        return f"model.layers.{n}.{nar}{sub}", role
    for p in ("base_model.model.", "transformer."):
        if mod.startswith(p):
            mod = mod[len(p):]
    if mod.startswith("layers."):
        mod = "model." + mod
    return mod, role


class AdapterManager:
    """요청마다 LoRA 묶음을 바꿔 끼운다.
    가중치에 직접 더하지 않고(bf16 가중치에 작은 차이를 더하면 반올림으로 대부분 사라짐),
    층 출력에 LoRA 몫을 더하는 훅을 단다: out += s·(alpha/rank)·(x·Aᵀ)·Bᵀ  (PEFT 와 같은 방식, 계산은 float32)."""

    def __init__(self):
        self.key = None
        self.handles = []
        self.report = None
        self.replaced = []                     # [(파라미터, 원래 값)] — 통째 교체 가중치(보조 디코더의 vae2llm·llm2vae)

    def clear(self):
        for h in self.handles:
            h.remove()
        self.handles = []
        for p, orig in self.replaced:          # 통째로 바꾼 가중치는 원래 값으로
            p.data.copy_(orig)
        self.replaced = []

    def apply(self, model, specs: list):
        import torch
        from safetensors import safe_open
        key = json.dumps(specs, sort_keys=True)
        if key == self.key:
            return self.report
        self.clear()
        device = next(model.parameters()).device
        per_module = {}                        # 모듈 경로 → [(A, B, 배율)]
        report = []
        for spec in specs:
            path = resolve_adapter(spec)
            scales = spec.get("scales") or {"ar": float(spec.get("scale", 1.0))}
            groups = {}
            full = {}                          # LoRA 가 아닌 '통째 교체' 텐서 (예: 보조 디코더 vae2llm.weight)
            with safe_open(str(path), framework="pt", device="cpu") as f:
                meta = f.metadata() or {}
                for k in f.keys():
                    mk = _module_key(k)
                    if mk is None:
                        if re.match(r"^(vae2llm|llm2vae)\.(weight|bias)$", k):
                            full[k] = f.get_tensor(k)
                        continue
                    groups.setdefault(mk[0], {})[mk[1]] = f.get_tensor(k)
            if full and float(scales.get("nar", 0) or 0) != 0:
                params = dict(model.named_parameters())
                for k, t in full.items():
                    p = params.get(k)
                    if p is None or tuple(p.shape) != tuple(t.shape):
                        print(f"[LoRA] 통째 교체 건너뜀 {k}", flush=True)
                        continue
                    self.replaced.append((p, p.data.detach().clone()))
                    p.data.copy_(t.to(p.device, p.dtype))
                print(f"[LoRA] {path.name}: 통째 교체 {len(full)}개({', '.join(sorted(full))})", flush=True)
            meta_alpha = float(meta.get("alpha", 0) or 0)
            if not meta_alpha and meta.get("yue2_lora_meta"):
                try:
                    meta_alpha = float(json.loads(meta["yue2_lora_meta"]).get("alpha", 0))
                except Exception:
                    pass
            done, skipped = 0, []
            for mod, parts in groups.items():
                if "A" not in parts or "B" not in parts:
                    continue
                slot = "nar" if ".nar_" in mod else "ar"
                s = float(scales.get(slot, 0) or 0)
                if s == 0:
                    continue
                try:
                    lin = model.get_submodule(mod)
                except AttributeError:
                    skipped.append(mod)
                    continue
                A, B = parts["A"].float(), parts["B"].float()
                rank = A.shape[0]
                alpha = float(parts["alpha"].float().item()) if "alpha" in parts else (meta_alpha or rank)
                W = lin.weight
                if (B.shape[0], A.shape[1]) != tuple(W.shape) or B.shape[1] != rank:
                    skipped.append(f"{mod} 크기 {(B.shape[0], A.shape[1])}≠{tuple(W.shape)}")
                    continue
                per_module.setdefault(mod, []).append([A.to(device), B.to(device), s * alpha / rank])
                done += 1
            report.append({"id": spec.get("id") or str(path), "file": path.name, "scales": scales, "modules": done,
                           "skipped": skipped[:5], "skipped_count": len(skipped)})
            print(f"[LoRA] {spec.get('id') or path.name}: 모듈 {done}개에 붙임 (세기 {scales})" + (f", 건너뜀 {len(skipped)}개" if skipped else ""), flush=True)
            if done == 0:
                raise RuntimeError(f"LoRA {spec.get('id') or path.name} 를 한 모듈에도 붙이지 못했어요(이름이 안 맞음): {skipped[:3]}")

        def make_hook(entries):
            def hook(module, inputs, output):
                x = inputs[0]
                extra = None
                for e in entries:
                    if e[0].device != x.device:
                        e[0], e[1] = e[0].to(x.device), e[1].to(x.device)
                    d = (x.float() @ e[0].t()) @ e[1].t() * e[2]
                    extra = d if extra is None else extra + d
                return (output.float() + extra).to(output.dtype)
            return hook

        for mod, entries in per_module.items():
            self.handles.append(model.get_submodule(mod).register_forward_hook(make_hook(entries)))
        self.key, self.report = key, report
        return report


ADAPTERS = AdapterManager()


def install_adapters(pipe):
    """pipe._load_model 뒤에 현재 요청의 LoRA 묶음을 맞춰 끼운다(한 번만 감쌈)."""
    if getattr(pipe, "_jk_adapters", False):
        return
    original = pipe._load_model
    pipe._jk_wanted = []

    base_backend = pipe.backend

    def _load_model(for_nar=False):
        model = original(for_nar=for_nar)
        ADAPTERS.apply(model, pipe._jk_wanted)
        # CUDA 그래프 경로(GraphAR)는 q·k·v 와 gate·up 가중치를 미리 합쳐 F.linear 로 바로 계산해서 층 훅을 건너뛴다.
        # 작곡(ar) 쪽 LoRA 가 있으면 그 곡만 eager 경로로 돌려 훅이 모든 층에 걸리게 한다(느려지지만 정확).
        ar = any(float((sp.get("scales") or {"ar": sp.get("scale", 1.0)}).get("ar", 0) or 0) != 0 for sp in pipe._jk_wanted)
        pipe.backend = "torch-eager" if (ar and base_backend == "torch") else base_backend
        return model

    pipe._load_model = _load_model
    pipe._jk_adapters = True
