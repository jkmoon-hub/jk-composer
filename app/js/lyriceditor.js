// 가사 편집·검사 창 — 악보의 가수 멜로디를 "2마디 = 한 줄"로 나누고, 줄마다 필요한 음절 수와 쓴 가사의 음절 수를 바로 대조한다.
// 소스: 지금 작곡 중인 곡(멜로디 트랙 → 가수 파트 악보) 또는 AI 곡 패키지(ai-songs/<id>/score.abc, lyrics.txt).
// 저장: 곡이면 곡 파일의 lyrics 필드(자동 저장·JSON 저장에 따라감), AI 곡이면 패키지의 lyrics.txt(영상에 바로 반영).
import { S, changed } from './state.js';
import { songToAbc } from './abc.js';
import { parseAbc } from './abcnotes.js';
import { lyricPlan, linesToText, textToLines, lineStatus, lyricBrief, lineSyllables, engWord, setEngOverride, getEngOverrides, loadEngOverrides } from './lyrics.js';
import { listAiSongs } from './aisong.js';
import { toast, download, safeName, copyText } from './ui.js';

const $ = (id) => document.getElementById(id);
const OVR_KEY = 'jk-eng-ovr';
let src = { kind: 'song', id: '' }, abc = null, plan = null, rows = [], aiList = [], saveTimer = null, saved = true, lang = 'en', metaTitle = '';
try { loadEngOverrides(JSON.parse(localStorage.getItem(OVR_KEY) || '{}')); } catch { /* ignore */ }

const nl = String.fromCharCode(10);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const text = () => linesToText(plan, rows);

function setMsg(m, kind = '') { const e = $('ly-msg'); e.textContent = m; e.className = 'ly-msg ' + kind; }
function setSaved(v, msg) { saved = v; $('ly-saved').textContent = msg || (v ? '저장됨 ✓' : '저장 중…'); }

// ───────── 불러오기
async function load() {
  abc = plan = null; rows = [];
  try {
    if (src.kind === 'song') {
      const out = songToAbc(S.song, { mode: 'vocal' });
      abc = parseAbc(out.abc); metaTitle = S.song.title;
      plan = lyricPlan(abc);
      rows = textToLines(plan, S.song.lyrics || '').rows;
    } else {
      const g = async (n) => { const r = await fetch(`/api/aisongs/${encodeURIComponent(src.id)}/${n}`); if (!r.ok) throw new Error(`${n} 를 읽을 수 없어요`); return r.text(); };
      const [a, l] = await Promise.all([g('score.abc'), g('lyrics.txt')]);
      abc = parseAbc(a); plan = lyricPlan(abc);
      metaTitle = (aiList.find((m) => m.id === src.id) || {}).title || src.id;
      rows = textToLines(plan, l).rows;
    }
    setMsg('');
  } catch (e) {
    setMsg('가사를 붙일 수 있는 멜로디를 찾지 못했어요: ' + (e.message || e), 'bad');
  }
  setSaved(true, '');
  render();
}

// ───────── 화면
function barLabel(sec, line) { const a = sec.start + line.bar0; return `${a}–${a + 1}`; }

function render() {
  const box = $('ly-list'); box.innerHTML = '';
  $('ly-tools').hidden = !plan;
  if (!plan) { updateSummary(); return; }
  plan.forEach((sec, si) => {
    const wrap = el('div', 'ly-sec');
    const total = sec.lines.length;
    wrap.appendChild(el('h3', '', `[${sec.tag}]  ${sec.start}~${sec.start + sec.bars - 1}마디${total ? ` · ${total}줄` : ' · 가사 없음'}`));
    // 줄과 쉬는 자리를 마디 순서대로
    let li = 0;
    for (let b = 0; b < sec.bars; b += 2) {
      const line = sec.lines[li];
      if (line && line.bar0 === b) { wrap.appendChild(row(si, li, sec, line)); li++; }
      else if (total) wrap.appendChild(el('div', 'ly-rest', `— ${sec.start + b}~${Math.min(sec.start + b + 1, sec.start + sec.bars - 1)}마디 쉼 —`));
    }
    box.appendChild(wrap);
  });
  updateSummary();
}

function row(si, li, sec, line) {
  const r = el('div', 'ly-row');
  r.appendChild(el('span', 'ly-bars', barLabel(sec, line)));
  const inp = el('input', 'ly-in'); inp.type = 'text'; inp.value = rows[si][li] || ''; inp.spellcheck = false; inp.placeholder = `${line.slots}음절`;
  const badge = el('span', 'ly-badge');
  const chips = el('div', 'ly-chips');
  const refresh = () => {
    const v = inp.value, st = lineStatus(v, line.slots);
    badge.className = 'ly-badge ' + (st.st === 1 ? 'ok' : st.st === 2 ? 'bad' : 'empty');
    r.classList.toggle('bad', st.st === 2);
    badge.textContent = st.st === 0 ? `0/${line.slots}` : `${st.n}/${line.slots}` + (st.st === 1 ? ' ✔' : st.n < line.slots ? ' 모자람' : ' 넘침');
    chips.innerHTML = '';
    if (st.st !== 0 && !/[가-힣]/.test(v)) {                    // 영어: 낱말마다 음절 어림을 보여 주고, 눌러서 고칠 수 있다
      for (const w of v.trim().split(/\s+/)) {
        const n = engWord(w.replace(/'/g, '')); if (!n) continue;
        const c = el('button', 'ly-chip', `${w.replace(/[^A-Za-z'’-]/g, '')}·${n}`); c.type = 'button';
        c.title = '이 낱말의 음절 수가 틀렸으면 눌러서 고치세요 (눌러서 1→2→3→4→1)';
        c.addEventListener('click', () => {
          const key = w.replace(/[^A-Za-z]/g, '').toLowerCase(); if (!key) return;
          setEngOverride(key, (n % 4) + 1);
          try { localStorage.setItem(OVR_KEY, JSON.stringify(getEngOverrides())); } catch { /* ignore */ }
          refresh(); updateSummary();
        });
        chips.appendChild(c);
      }
    }
  };
  inp.addEventListener('input', () => { rows[si][li] = inp.value; refresh(); updateSummary(); schedule(); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const all = [...document.querySelectorAll('#ly-list .ly-in')]; const i = all.indexOf(inp); (all[i + (e.shiftKey ? -1 : 1)] || inp).focus(); }
  });
  r.append(inp, badge, chips);
  refresh();
  return r;
}

function updateSummary() {
  if (!plan) { $('ly-sum').textContent = ''; return; }
  let n = 0, ok = 0, bad = 0, empty = 0;
  plan.forEach((sec, si) => sec.lines.forEach((l, li) => { n++; const st = lineStatus(rows[si][li], l.slots).st; if (st === 1) ok++; else if (st === 2) bad++; else empty++; }));
  const sum = $('ly-sum');
  sum.innerHTML = `전체 <b>${n}</b>줄 · 맞음 <b class="okc">${ok}</b> · 음절 수 틀림 <b class="badc">${bad}</b> · 아직 안 씀 <b>${empty}</b>`;
  $('ly-dl').disabled = $('ly-copy').disabled = false;
  const first = document.querySelector('#ly-list .ly-badge.bad');
  $('ly-next').hidden = !first;
}

// ───────── 저장
function schedule() { setSaved(false); clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); }
async function save() {
  if (!plan) return;
  clearTimeout(saveTimer);
  const t = text();
  try {
    if (src.kind === 'song') {
      const empty = rows.every((r) => r.every((x) => !(x || '').trim()));
      if (empty) delete S.song.lyrics; else S.song.lyrics = t;
      changed();
    } else {
      const r = await fetch(`/api/aisongs/${encodeURIComponent(src.id)}/lyrics.txt`, { method: 'PUT', body: t });
      if (!r.ok) throw new Error('저장 실패 (' + r.status + ')');
    }
    setSaved(true, src.kind === 'song' ? '곡에 저장됨 ✓' : 'AI 곡 가사 저장됨 ✓ (영상에 바로 반영)');
  } catch (e) { setSaved(false, '⚠ 저장 실패'); toast('가사를 저장하지 못했어요: ' + (e.message || e), { kind: 'err', ms: 5000 }); }
}

// ───────── 창
async function refreshSources() {
  aiList = await listAiSongs();
  const sel = $('ly-src');
  sel.innerHTML = '<option value="song">지금 작곡 중인 곡</option>' + aiList.map((m) => `<option value="ai:${m.id}">🎤 AI 곡 · ${m.title}${m.subtitle ? ' (' + m.subtitle.replace(/^AI 작곡 · /, '') + ')' : ''}</option>`).join('');
  sel.value = src.kind === 'ai' && aiList.some((m) => m.id === src.id) ? 'ai:' + src.id : 'song';
}

export async function openLyrics() {
  $('modal-lyrics').hidden = false;
  await refreshSources();
  const v = $('ly-src').value;
  src = v.startsWith('ai:') ? { kind: 'ai', id: v.slice(3) } : { kind: 'song', id: '' };
  await load();
}

export function initLyrics() {
  $('ly-src').addEventListener('change', async (e) => {
    if (!saved) await save();
    const v = e.target.value; src = v.startsWith('ai:') ? { kind: 'ai', id: v.slice(3) } : { kind: 'song', id: '' };
    await load();
  });
  $('ly-lang').addEventListener('change', (e) => { lang = e.target.value; });
  document.querySelector('#modal-lyrics [data-close]').addEventListener('click', () => { if (!saved) save(); });
  $('ly-paste-open').addEventListener('click', () => { $('ly-paste-box').hidden = !$('ly-paste-box').hidden; if (!$('ly-paste-box').hidden) $('ly-paste').value = plan ? text() : ''; });
  $('ly-paste-apply').addEventListener('click', () => {
    if (!plan) return;
    const { rows: nr, extra } = textToLines(plan, $('ly-paste').value);
    rows = nr; render(); schedule(); $('ly-paste-box').hidden = true;
    toast(extra ? `가사를 넣었어요. 짝을 못 찾은 ${extra}줄은 빠졌어요.` : '가사를 넣었어요. 줄마다 음절 수를 확인하세요.', { kind: extra ? 'warn' : 'ok', ms: 4000 });
  });
  $('ly-dl').addEventListener('click', () => { if (plan) download(new Blob([text()], { type: 'text/plain;charset=utf-8' }), `${safeName(metaTitle || 'lyrics')}-가사.txt`); });
  $('ly-copy').addEventListener('click', async () => toast((await copyText(text())) ? '가사를 복사했어요' : '복사하지 못했어요', { ms: 1800 }));
  $('ly-brief').addEventListener('click', async () => {
    if (!plan) return;
    const md = lyricBrief(plan, { title: metaTitle, key: abc.key, bpm: abc.bpm, lang, mood: (src.kind === 'song' && S.song.brief) || '', theme: $('ly-theme').value.trim() });
    toast((await copyText(md)) ? '가사 담당에게 줄 의뢰문을 복사했어요. 다른 채팅에 붙여넣으세요.' : '복사하지 못했어요', { ms: 3000 });
  });
  $('ly-next').addEventListener('click', () => { const b = document.querySelector('#ly-list .ly-badge.bad'); if (b) { const i = b.parentElement.querySelector('.ly-in'); i.scrollIntoView({ block: 'center' }); i.focus(); } });
}
