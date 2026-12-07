"""YuE2 ABC 악보 조옮김(완전4도 위 = +5 반음 등). 조표(K:)와 코드 이름, 음표를 함께 옮긴다.

  python tools/abc-transpose.py in.abc out.abc --steps 5

방식: 음 이름을 '글자 단위'로 옮기고(+5 반음이면 3글자: C->F), 조표도 같은 만큼 옮긴다.
같은 장음계/단음계끼리 같은 거리로 옮기면 조표에 따른 숨은 #/b 가 그대로 맞고, 직접 붙은 ^ _ = 기호도 그대로 둬도 맞다.
지원 거리: +5(4도 위), -7(5도 아래, 같은 글자 이동), +7(5도 위), -5(4도 아래), +12/-12(옥타브).
"""
import argparse
import re

LET = "CDEFGAB"
SEMI = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
# 반음 거리 → 글자 거리
LETTER_STEPS = {5: 3, -7: -4, 7: 4, -5: -3, 12: 7, -12: -7, 0: 0}


def move_root(name, steps):
    """'F#' 'Bb' 'C' 같은 이름을 steps 반음 옮기되, 글자는 LETTER_STEPS 만큼."""
    l, acc = name[0].upper(), name[1:]
    off = acc.count("#") - acc.count("b")
    ls = LETTER_STEPS[steps]
    i = LET.index(l) + ls
    nl = LET[i % 7]
    want = (SEMI[l] + off + steps) % 12
    d = (want - SEMI[nl]) % 12
    d = d - 12 if d > 6 else d
    return nl + ("#" * d if d > 0 else "b" * (-d))


def move_note(m, steps):
    acc, letter, octs = m.group(1) or "", m.group(2), m.group(3)
    pos = LET.index(letter.upper()) + (7 if letter.islower() else 0)
    pos += octs.count("'") * 7 - octs.count(",") * 7
    pos += LETTER_STEPS[steps]
    o, li = divmod(pos, 7)
    ch = LET[li]
    if o <= 0:
        return acc + ch + "," * (-o)
    return acc + ch.lower() + "'" * (o - 1)


def transpose(text, steps):
    out = []
    in_body = False
    for line in text.split("\n"):
        if re.match(r"^K:", line):
            m = re.match(r"^K:\s*([A-G][#b]?)(.*)$", line)
            if m:
                line = "K:" + move_root(m.group(1), steps) + m.group(2)
            out.append(line)
            in_body = True
            continue
        if not in_body or re.match(r"^[A-Za-z]:", line) or line.startswith("%") or line.startswith("V:"):
            out.append(line)
            continue
        parts = re.split(r'("[^"]*")', line)
        for i, p in enumerate(parts):
            if p.startswith('"'):
                parts[i] = re.sub(r'^"([A-G][#b]?)(.*?)(?:/([A-G][#b]?))?"$',
                                  lambda m: '"' + move_root(m.group(1), steps) + m.group(2) + ("/" + move_root(m.group(3), steps) if m.group(3) else "") + '"', p)
            else:
                parts[i] = re.sub(r"(\^{1,2}|_{1,2}|=)?([A-Ga-g])([',]*)", lambda m: move_note(m, steps), p)
        out.append("".join(parts))
    return "\n".join(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--steps", type=int, default=5)
    a = ap.parse_args()
    t = open(a.src, encoding="utf-8").read()
    open(a.dst, "w", encoding="utf-8", newline="\n").write(transpose(t, a.steps))
    print("ok", a.steps)
