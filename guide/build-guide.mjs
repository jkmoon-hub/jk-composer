// RunPod + YuE2 가이드 페이지(아티팩트용 HTML)를 만든다 — 서버 키트 파일(yue2-server/)을 그대로 읽어 페이지에 넣는다.
//   node guide/build-guide.mjs   →  guide/runpod-yue2-guide.html
// 내용을 고치려면 이 파일의 글을 고치고 다시 실행한 뒤 아티팩트를 다시 올린다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const REF = 'https://runpod.io?ref=3lyh4lt3';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const KIT = ['setup.sh', 'probe.py', 'run_batch.py', 'pack_results.py', 'run_all.sh'];
const kitFile = (n) => fs.readFileSync(path.join(ROOT, 'yue2-server', n), 'utf8').replace(/\r\n/g, '\n');
const personal = /moonj|Dropbox|jkmoon|nastem|@gmail|token=/i;
for (const n of KIT) if (personal.test(kitFile(n))) throw new Error(`${n} 에 개인 정보로 보이는 글자가 있어요`);

let blockId = 0;
const code = (text, label = '') => { const id = 'c' + ++blockId; return `<div class="code"><div class="code-bar"><span>${esc(label)}</span><button class="copy" data-copy="${id}" type="button">복사</button></div><pre id="${id}">${esc(text)}</pre></div>`; };

const PROMPT = `RunPod 에서 YuE2(AI 작곡 모델)로 곡을 만들려고 해. 아래 순서로 진행해 줘.

지켜 줄 것
- 서버를 켜기 전에 반드시 나한테 비용(RTX 4090 약 $0.90/시간, 한 번에 보통 $0.1~0.4)을 알려 주고 승인을 받아.
- 비밀번호, 결제 정보, API 키는 입력하지 마. 로그인과 결제는 내가 직접 해.
- 끝나면 결과를 받아서 크기를 확인한 뒤에만 서버를 Stop Pod 하고, 목록에서 $0.00/hr 로 바뀌었는지 확인해 줘.

순서
1. 이 가이드 페이지의 "서버 키트" 파일 5개(setup.sh, probe.py, run_batch.py, pack_results.py, run_all.sh)를 내 컴퓨터의 yue2-server 폴더에 저장해 줘. 줄바꿈은 LF 로.
2. 내가 만들 곡의 요청 파일을 queue/<곡이름>/<조건이름>/request.json 으로 만들어 줘. 형식은 가이드의 "요청 파일" 부분을 따라.
3. yue2-server 폴더와 queue 폴더를 zip 하나로 묶어 줘.
4. 크롬에서 https://console.runpod.io/deploy 를 열어 RTX 4090 카드를 고르고(템플릿 PyTorch 2.8.0), 요약에 1x RTX 4090 · 약 $0.90/hr 가 보이는지 확인한 뒤 Deploy Pod.
5. 서버 상세의 Connect 탭에서 Jupyter Lab 이 Ready 가 되면 콘솔에 있는 링크(토큰 포함)로 열고, zip 을 /workspace 에 올려 줘.
6. Jupyter 터미널에서 이 한 줄을 실행하고 로그(/workspace/run_all.log)를 짧게 나눠 확인해 줘:
   cd /workspace && python -m zipfile -e <zip 이름> . && sed -i 's/\\r$//' yue2-server/*.sh yue2-server/*.py && (nohup bash yue2-server/run_all.sh > /workspace/run_all.log 2>&1 &)
7. 끝나면 /workspace/yue2_out_….zip 을 크롬 주소창에서 <Jupyter 주소>/files/workspace/<이름>?download=1 로 열어 받아 줘.
8. 받은 파일 크기를 서버 쪽 크기와 비교해서 같으면 서버를 정지하고, 결과를 풀어서 곡별 audio.flac 위치를 알려 줘.`;

const REQ = `{
  "style": "female vocal, airy breathy young voice, soft and laid-back, Korean and English lyrics, dreamy lo-fi pop, UK garage 2-step beat, 130 BPM",
  "lyrics": "[Intro]\\n\\n[Verse]\\n\\n[Pre-Chorus]\\n\\n[Chorus]\\n\\n[Verse]\\n\\n[Chorus]\\n\\n[Bridge]\\n\\n[Chorus]\\n\\n[Outro]\\n",
  "cot": "full",
  "seed": 2031,
  "abc": null,
  "cfg_scale": null,
  "id": "mysong-a"
}`;

const ZIP = `python -c "import zipfile,pathlib; z=zipfile.ZipFile('job.zip','w'); [z.write(p) for d in ('yue2-server','queue') for p in pathlib.Path(d).rglob('*') if p.is_file()]"`;

const html = `<title>YuE2 클라우드 작곡 가이드</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;700&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
/* 레이아웃: 한 줄 폭 읽기 문서. 단계는 실제 순서라 번호를 붙이고, 코드는 복사 막대가 달린 블록으로 */
:root { --bg:#f4f6f9; --panel:#ffffff; --fg:#161b26; --dim:#5a6478; --line:#d8dee9; --accent:#0a62c9; --accent-fg:#ffffff; --warn-bg:#fff4e0; --warn-fg:#7a4a00; --warn-line:#f0c987; --code-bg:#10151f; --code-fg:#dfe6f2; --code-bar:#1a2130; --ok:#0b7a53;
  --sans:"IBM Plex Sans KR","Noto Sans KR","Malgun Gothic",system-ui,sans-serif; --mono:"IBM Plex Mono",ui-monospace,Consolas,monospace; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#0e131b; --panel:#151b26; --fg:#e6ebf3; --dim:#97a3b8; --line:#273044; --accent:#6aaaff; --accent-fg:#071426; --warn-bg:#2b2110; --warn-fg:#f3c77a; --warn-line:#5a4318; --code-bg:#0a0e15; --code-fg:#dfe6f2; --code-bar:#161d2a; --ok:#4cd6a1; color-scheme:dark; } }
:root[data-theme="dark"] { --bg:#0e131b; --panel:#151b26; --fg:#e6ebf3; --dim:#97a3b8; --line:#273044; --accent:#6aaaff; --accent-fg:#071426; --warn-bg:#2b2110; --warn-fg:#f3c77a; --warn-line:#5a4318; --code-bg:#0a0e15; --code-fg:#dfe6f2; --code-bar:#161d2a; --ok:#4cd6a1; color-scheme:dark; }
body { background:var(--bg); color:var(--fg); font-family:var(--sans); font-size:16px; line-height:1.7; padding-block:28px 64px; padding-left:max(16px, env(safe-area-inset-left, 0px)); padding-right:max(16px, env(safe-area-inset-right, 0px)); }
main { max-width:760px; margin:0 auto; display:flex; flex-direction:column; gap:28px; min-width:0; }
h1 { font-size:clamp(26px, 5vw, 36px); line-height:1.25; margin:0; text-wrap:balance; letter-spacing:-0.01em; }
h2 { font-size:21px; margin:0 0 10px; text-wrap:balance; }
h3 { font-size:16px; margin:18px 0 6px; }
p { margin:8px 0; }
a { color:var(--accent); }
.lead { color:var(--dim); font-size:17px; margin:10px 0 0; }
.notice { background:var(--warn-bg); color:var(--warn-fg); border:1px solid var(--warn-line); border-radius:8px; padding:12px 14px; font-size:15px; }
.notice b { color:inherit; }
section { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:20px 22px; min-width:0; }
.step { display:flex; gap:12px; align-items:baseline; }
.step .n { flex:none; min-width:28px; height:28px; border-radius:50%; background:var(--accent); color:var(--accent-fg); font-weight:700; display:inline-flex; align-items:center; justify-content:center; font-size:14px; }
.facts { display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:10px 18px; margin:10px 0 0; padding:0; list-style:none; }
.facts li { padding-left:2px; font-size:15px; min-width:0; }
.facts b { display:block; font-size:12px; letter-spacing:.06em; color:var(--dim); font-weight:500; text-transform:uppercase; }
.cta { display:inline-block; background:var(--accent); color:var(--accent-fg); text-decoration:none; font-weight:700; padding:11px 18px; border-radius:8px; margin:6px 0; }
.cta:focus-visible, button:focus-visible, summary:focus-visible, a:focus-visible { outline:3px solid var(--accent); outline-offset:2px; }
.code { border:1px solid var(--line); border-radius:8px; overflow:hidden; margin:10px 0; background:var(--code-bg); min-width:0; }
.code-bar { display:flex; justify-content:space-between; align-items:center; gap:8px; background:var(--code-bar); color:#9fb0c8; font:500 12px var(--mono); padding:6px 10px; }
.copy { font:600 12px var(--sans); background:transparent; color:#cfe0ff; border:1px solid #3a4a66; border-radius:6px; padding:3px 10px; cursor:pointer; }
.copy:hover { background:#24304a; }
pre { margin:0; padding:12px 14px; overflow-x:auto; color:var(--code-fg); font:400 13px/1.6 var(--mono); white-space:pre; tab-size:2; }
code { font-family:var(--mono); font-size:.92em; background:color-mix(in srgb, var(--accent) 10%, transparent); padding:1px 5px; border-radius:4px; }
details { border:1px solid var(--line); border-radius:8px; padding:8px 12px; margin:8px 0; background:var(--panel); }
summary { cursor:pointer; font-weight:500; }
ol, ul { padding-left:22px; margin:8px 0; }
li { margin:4px 0; }
.dim { color:var(--dim); }
.tbl { overflow-x:auto; }
table { border-collapse:collapse; width:100%; font-size:15px; }
th, td { text-align:left; padding:7px 10px; border-bottom:1px solid var(--line); vertical-align:top; }
th { color:var(--dim); font-weight:500; font-size:13px; }
footer { color:var(--dim); font-size:13px; }
@media (max-width:520px) { section { padding:16px; } }
@media (prefers-reduced-motion: no-preference) { .copy { transition:background .15s; } }
</style>

<main>
  <header>
    <h1>YuE2 클라우드 작곡 가이드</h1>
    <p class="lead">그래픽카드가 없는 컴퓨터에서도 RunPod 클라우드 GPU를 빌려 AI(YuE2)로 곡을 만드는 방법입니다. 제가 실제로 한 순서와 파일을 그대로 적었어요.</p>
  </header>

  <div class="notice"><b>광고 표기:</b> 아래 RunPod 링크는 추천 링크입니다. 이 링크로 가입하고 충전하시면 제작자도 RunPod 크레딧을 받습니다. 가입자 보너스와 조건은 RunPod 정책에 따라 바뀔 수 있어요.</div>

  <section id="know">
    <h2>시작하기 전에</h2>
    <ul class="facts">
      <li><b>내 컴퓨터</b>사양 상관없음. 인터넷과 크롬이 있으면 됩니다.</li>
      <li><b>서버 요금</b>RTX 4090 시간당 약 $0.90. 켜 둔 시간만큼 내요.</li>
      <li><b>한 번 작업 비용</b>제 실측: 5곡 생성에 서버 265초, 설치까지 10분 안팎, 약 $0.2 (GPU 상황에 따라 달라요).</li>
      <li><b>곡 길이</b>보통 약 3분. 구성에 따라 짧게 끝나는 곡도 있어요.</li>
    </ul>
    <h3>꼭 알아 둘 것</h3>
    <ul>
      <li><b>서버를 Stop 하면 안의 파일이 전부 지워집니다.</b> 결과를 내려받아 확인한 뒤에 Stop 하세요. Stop 하지 않고 두면 계속 과금돼요.</li>
      <li>Stop 한 서버는 GPU를 다른 사람이 가져가 다시 안 켜질 수 있어요. 그땐 새 서버를 만들면 됩니다.</li>
      <li>빠른 한국어 곡은 발음이 아쉽습니다. 영어 곡과 느린 곡이 낫습니다.</li>
      <li>첫 곡을 만들 때 모델(약 7.8GB)을 내려받느라 서버를 새로 켤 때마다 몇 분 더 걸려요.</li>
      <li><b>이용 조건:</b> YuE2 모델은 개인 창작자가 만든 곡을 게시·수익화할 수 있고, 회사의 상업적 사용은 안 됩니다. 곡을 올릴 때 <code>YuE2</code> 또는 <code>#YuE2</code> 표기를 권장해요. 시판 곡을 커버해 올릴 땐 원곡 저작권이 따로 있습니다.</li>
    </ul>
  </section>

  <section id="s1">
    <h2 class="step"><span class="n">1</span>RunPod 가입</h2>
    <p><a class="cta" href="${REF}" target="_blank" rel="noopener sponsored">추천 링크로 RunPod 가입하기</a></p>
    <ul>
      <li><b>Google 계정으로 로그인</b>해서 가입해야 추천이 적용돼요.</li>
      <li>서버를 쓰려면 먼저 잔액을 충전해야 합니다. RunPod 문서 기준으로 <b>$10 이상 충전</b>하면 가입자와 추천인이 보너스를 받습니다. 비유럽 지역은 $5~$500 무작위인데 대부분 $5 안팎이에요. 조건은 바뀔 수 있으니 콘솔의 <b>Refer &amp; earn</b> 화면에서 확인하세요.</li>
      <li>결제 정보는 <b>본인이 직접</b> 입력하세요. Claude에게 카드 번호나 비밀번호를 알려 주지 마세요.</li>
    </ul>
  </section>

  <section id="s2">
    <h2 class="step"><span class="n">2</span>방법 A. Claude에게 맡기기</h2>
    <p>Claude Code 와 Chrome 확장을 쓰면, 서버 켜기부터 결과 받기, 끄기까지 Claude가 내 크롬 화면을 보며 대신 눌러 줍니다. 제가 이 방법으로 했어요. 아래 글을 복사해 Claude Code 에 붙여 넣으세요.</p>
    ${code(PROMPT, 'Claude Code 에 붙여 넣을 글')}
    <p class="dim">Claude는 내가 로그인한 크롬 화면을 직접 조작합니다. 서버를 켜기 전에 비용 승인을 물어보는지, 끝난 뒤 Stop 하는지 지켜보세요. 버튼 위치는 RunPod 화면이 바뀌면 달라질 수 있어요.</p>
  </section>

  <section id="s3">
    <h2 class="step"><span class="n">3</span>방법 B. 직접 하기</h2>
    <ol>
      <li><b>서버 만들기:</b> <code>console.runpod.io/deploy</code> 에서 <b>RTX 4090</b> 카드를 고릅니다(템플릿 PyTorch 2.8.0 · CUDA 12.8.1 · Ubuntu 24.04). 요약에 <code>1x RTX 4090 · 약 $0.90/hr</code> 가 보이면 Deploy Pod.</li>
      <li><b>Jupyter 열기:</b> 서버 상세 → Connect 탭 → <code>Port 8888 → Jupyter Lab</code> 이 Ready 가 되면 콘솔의 링크를 누릅니다. 주소만 직접 치면 토큰을 물으니 콘솔 링크(토큰 포함)로 여세요. 이 링크는 남에게 보이지 않게 하세요.</li>
      <li><b>작업 파일 만들기(내 컴퓨터):</b> 아래 "서버 키트" 5개 파일을 <code>yue2-server</code> 폴더에, 요청 파일을 <code>queue/곡이름/조건이름/request.json</code> 에 저장하고 zip 으로 묶습니다.
        ${code(ZIP, 'zip 만들기 (yue2-server 와 queue 가 있는 폴더에서)')}
      </li>
      <li><b>올리기:</b> Jupyter 왼쪽 파일 창의 올리기 버튼으로 <code>job.zip</code> 을 <code>/workspace</code> 에 올립니다.</li>
      <li><b>실행:</b> Jupyter 런처의 Terminal 을 열고 한 줄을 실행합니다. 윈도우에서 저장한 파일은 줄바꿈이 달라 오류가 나는 일이 있어 <code>sed</code> 로 고쳐 줘요.
        ${code(`cd /workspace && python -m zipfile -e job.zip . && sed -i 's/\\r$//' yue2-server/*.sh yue2-server/*.py && (nohup bash yue2-server/run_all.sh > /workspace/run_all.log 2>&1 &)`, '터미널에 붙여 넣기')}
        진행은 <code>tail -f /workspace/run_all.log</code> 로 봅니다. 설치와 모델 내려받기에 몇 분, 곡당 약 1분입니다.
      </li>
      <li><b>받기:</b> 끝나면 <code>/workspace/yue2_out_날짜-시각.zip</code> 이 생깁니다. 크롬 주소창에 <code>https://서버ID-8888.proxy.runpod.net/files/workspace/이름.zip?download=1</code> 을 직접 열면 내려받아져요(링크 클릭 말고 주소창 입력).</li>
      <li><b>끄기:</b> 받은 파일이 열리고 크기가 같은지 확인한 뒤 서버 상세에서 <b>Stop → Stop Pod</b>. 서버 목록에서 요금이 <code>$0.00/hr</code> 로 바뀐 것을 확인하세요.</li>
    </ol>
  </section>

  <section id="s4">
    <h2 class="step"><span class="n">4</span>요청 파일 (곡 주문서)</h2>
    <p><code>queue/곡이름/조건이름/request.json</code> 한 개가 곡 한 개입니다. 조건 이름만 다르게 여러 개 만들면 한 번에 비교할 수 있어요.</p>
    ${code(REQ, 'request.json 예')}
    <div class="tbl"><table>
      <thead><tr><th>항목</th><th>뜻</th></tr></thead>
      <tbody>
        <tr><td><code>style</code></td><td>분위기, 목소리, 반주를 영어 문장으로. 실존 가수 이름 대신 분위기를 묘사하세요. 목소리 성별 선택 기능은 없어서 문장과 시드로 간접 조절합니다.</td></tr>
        <tr><td><code>lyrics</code></td><td><code>[Intro] [Verse] [Pre-Chorus] [Chorus] [Interlude] [Bridge] [Outro]</code> 구간 태그. 가사 줄은 비워 두면 모델이 멜로디와 목소리를 직접 씁니다(결과에 <code>score.abc</code> 악보가 같이 나와요).</td></tr>
        <tr><td><code>cot</code></td><td><code>full</code> 모델이 악보를 직접 씀 · <code>melody</code> 내가 준 악보(<code>abc</code>)를 따름</td></tr>
        <tr><td><code>seed</code></td><td>같은 설정에 시드만 바꿔 여러 번 만들면 곡이 달라져요. 보통 한 시드만 곡 전체 구성이 나오므로 3~4개를 만들어 고르세요.</td></tr>
        <tr><td><code>abc</code> <code>cfg_scale</code></td><td>쓰지 않으면 <code>null</code>. <code>cfg_scale</code> 1.2 는 문장 지시를 조금 강하게 따르게 합니다.</td></tr>
      </tbody>
    </table></div>
    <h3>결과</h3>
    <p>받은 zip 을 풀면 <code>곡이름/조건이름/</code> 안에 <code>audio.flac</code>(들어 볼 소리), <code>score.abc</code>(모델이 쓴 악보), <code>result.json</code>(길이·성공 여부), <code>run.log</code>(진행 기록)가 있어요. 조건별로 들어 보고 마음에 드는 곡을 고르세요.</p>
  </section>

  <section id="kit">
    <h2>서버 키트 (파일 5개)</h2>
    <p>제가 쓴 설치·실행 스크립트입니다. <code>yue2-server</code> 폴더에 같은 이름으로 저장하세요. 모두 서버(Linux)에서만 쓰이고 내 컴퓨터에서는 실행하지 않아요.</p>
    ${KIT.map((n) => `<details><summary><code>${n}</code></summary>${code(kitFile(n), n)}</details>`).join('\n    ')}
  </section>

  <section id="fix">
    <h2>막혔을 때</h2>
    <ul>
      <li><b>설치 중 다운로드가 멈춤:</b> 터미널에서 <code>pkill -f run_all.sh; pkill -f "pip install"</code> 후 다시 실행하세요. 계속 멈추면 그 서버를 지우고 새 서버로 하세요.</li>
      <li><b>"Your Pod's GPUs are no longer available":</b> 정지했던 서버를 다시 켜려 할 때 나옵니다. 새 서버를 만드세요.</li>
      <li><b>곡이 일부만 실패:</b> <code>run.log</code> 에 원인이 있어요. 그 조건만 다시 돌리려면 <code>bash yue2-server/run_all.sh --only 조건이름</code>.</li>
      <li><b>메모리 부족:</b> 24GB GPU(4090 등)가 필요합니다. 더 작은 GPU는 안 돼요.</li>
    </ul>
  </section>

  <footer>이 가이드는 제가 2026년 11월에 실제로 RunPod RTX 4090 에서 YuE2 로 곡을 여러 개 만든 과정을 정리한 것입니다. 화면과 요금, 보너스 조건은 바뀔 수 있습니다. 음악 생성 모델 YuE2 의 이용 조건은 모델 공식 페이지를 확인하세요.</footer>
</main>

<script>
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  const pre = document.getElementById(b.dataset.copy); const text = pre.textContent;
  const done = () => { const old = b.textContent; b.textContent = '복사됨'; setTimeout(() => { b.textContent = old; }, 1500); };
  try { await navigator.clipboard.writeText(text); done(); }
  catch { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = '선택됨 — Ctrl+C'; setTimeout(() => { b.textContent = '복사'; }, 2500); }
});
</script>
`;
fs.writeFileSync(path.join(HERE, 'runpod-yue2-guide.html'), html);
console.log(`저장: guide/runpod-yue2-guide.html (${(Buffer.byteLength(html) / 1024).toFixed(1)}KB, 키트 ${KIT.length}개 파일 포함)`);
