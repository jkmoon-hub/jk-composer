// 공용 UI 도우미: 토스트, 다운로드, 클립보드
const box = document.getElementById('toasts');

export function toast(msg, { kind = '', ms = 3500, actions = [] } = {}) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);
  const close = () => el.remove();
  for (const a of actions) {
    const b = document.createElement('button');
    b.textContent = a.label;
    b.addEventListener('click', () => { a.fn(); close(); });
    el.appendChild(b);
  }
  box.appendChild(el);
  if (ms) setTimeout(close, actions.length ? Math.max(ms, 9000) : ms);
  return { el, close, set: (t) => { span.textContent = t; } };
}

export function download(blobOrText, name, type = 'application/octet-stream') {
  const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 폴백 */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* ignore */ }
  ta.remove();
  return ok;
}

export const safeName = (s) => (s || '곡').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 60) || '곡';
