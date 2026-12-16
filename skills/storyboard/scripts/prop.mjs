// 소품 판: 소품 라이브러리(<작품>/_props/PRP-NN/)의 소품 하나를 원본(source/prop.mjs)으로 빌드하고 확인 렌더를 만든다.
//
//   node prop.mjs <판 폴더> <단계>
//
// <판 폴더>는 작품/_props/PRP-NN/draft(만드는 중) 또는 v00N.
//
// 단계
//   build     source/prop.mjs → prop.glb · prop_occ.glb(검은 가림용) · prop_build.json(원본 해시)
//   preview   네 방향(앞·오른쪽·뒤·왼쪽) + 3/4 렌더, 레퍼런스(턴어라운드)와 나란히 → preview/*.png, preview/sheet.jpg, thumbnail.png
//   all       build → preview
//   start     source/prop.mjs가 없을 때 예시(<스킬>/templates/prop_source.mjs)를 복사해 시작
//   spec      forma 문법 설명을 출력
//
// source/prop.mjs가 내보내는 것 (좌표: x=오른쪽, y=앞, z=위, m. 원점은 바닥 가운데 — 들고 쓰는 소품은 NOTE에 다르게 적을 수 있다)
//   buildProp({add, f, MAT}) → { look? }   소품 모델(add로 forma 줄 추가)
//   SIZE      [가로, 깊이, 높이] (m)         확인 렌더의 화면 크기를 정한다
//   선택:
//   ALPHA     { 재질 이름: 불투명도 }         유리 등
//   REFS      [이미지 절대 경로, ...]        턴어라운드·레퍼런스(대조 시트에 나란히)
//   NOTE      '원점 = 잔 바닥 가운데'처럼 씬 파일이 놓을 때 알아야 할 것
//
// 씬에 연결하면 앱이 prop.glb·prop_occ.glb를 씬의 blockout/assets/prop_<소품 id>.glb·prop_<소품 id>_occ.glb로 복사한다.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensureTools } from './blockout/lib/tools.mjs';
import { f, MAT, toGl, formaRunner } from './blockout/lib/forma.mjs';

const [dirArg, step = 'all'] = process.argv.slice(2);
if (!dirArg) { console.error('사용법: node prop.mjs <판 폴더> <build|preview|all|start|spec>'); process.exit(2); }
const dir = resolve(dirArg);
const srcPath = join(dir, 'source', 'prop.mjs');
if (step === 'spec') {
  const { forma } = await ensureTools();
  const run = (args) => execFileSync(forma, ['spec', ...args], { encoding: 'utf8' });
  console.log(run([]));
  for (const t of ['curves', 'deform', 'uv', 'remesh']) console.log(`\n── ${t}\n${run(['--topic', t])}`);
  console.log('\n── 이 스킬에서: 이름 = 식 | 변환 | mat(...) 한 줄을 buildProp의 add()로 넣는다. _로 시작하는 이름은 임시. 예시: templates/prop_source.mjs');
  process.exit(0);
}
if (step === 'start') {
  if (existsSync(srcPath)) { console.log(`이미 원본이 있습니다: ${srcPath}`); process.exit(0); }
  mkdirSync(join(dir, 'source'), { recursive: true });
  copyFileSync(new URL('../templates/prop_source.mjs', import.meta.url), srcPath);
  console.log(`예시를 복사했습니다: ${srcPath} — 레퍼런스를 보고 고친 뒤 all을 돌리세요`);
  process.exit(0);
}
if (!existsSync(srcPath)) { console.error(`소품 원본이 없습니다: ${srcPath} — start로 시작하세요`); process.exit(1); }
const P = await import(pathToFileURL(srcPath).href + `?t=${Date.now()}`);
if (typeof P.buildProp !== 'function') { console.error('source/prop.mjs에 buildProp이 없습니다'); process.exit(1); }
const PV = join(dir, 'preview'), JOBS = join(PV, 'jobs');
const rel = (p) => p.replace(/\\/g, '/');
const J = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const warn = [];
const T = await ensureTools();

/** source/ 아래 .mjs·.js·.json 파일(경로 순)의 해시 — 앱 서버의 sourceHash와 같은 계산 */
function sourceHash() {
  const files = [];
  const walk = (r0) => {
    for (const e of readdirSync(join(dir, ...r0.split('/')), { withFileTypes: true })) {
      const r = `${r0}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else if (/\.(mjs|js|json)$/i.test(e.name)) files.push(r);
    }
  };
  walk('source');
  const h = createHash('sha1');
  for (const r of files.sort()) {
    const fileHash = createHash('sha1').update(readFileSync(join(dir, ...r.split('/')))).digest('hex');
    h.update(`${r}\n${fileHash}\n`);
  }
  return h.digest('hex');
}

// ── build ─────────────────────────────────────────────────
function build() {
  const forma = formaRunner(T.forma, dir, P.ALPHA ?? { glass: 0.16 });
  const L = ['units("m")'];
  const out = P.buildProp({ add: (s) => L.push(s), f, MAT, toGl }) ?? {};
  forma('prop', L.join('\n') + '\n', false);
  // 가림용: 같은 모양, 재질은 검정(블록아웃 ID 패스에서 인물을 가리는 데 쓴다)
  const occ = L.join('\n').replace(/color=\([^)]*\)/g, 'color=(0,0,0)');
  forma('prop_occ', occ + '\n', false);
  for (const n of ['prop.forma', 'prop_occ.forma']) if (existsSync(join(dir, n))) rmSync(join(dir, n));
  if (!Array.isArray(P.SIZE) || P.SIZE.length !== 3) warn.push('SIZE [가로, 깊이, 높이]가 없음 — 확인 렌더 크기를 0.5m로 잡아요');
  writeFileSync(join(dir, 'prop_look.json'), JSON.stringify(out.look ?? {}, null, 1));
  writeFileSync(join(dir, 'prop_build.json'), JSON.stringify({ source: sourceHash(), size: P.SIZE ?? null, note: P.NOTE ?? '', at: new Date().toISOString() }, null, 1));
  console.log(`소품: prop.glb · prop_occ.glb${P.SIZE ? ` (${P.SIZE.join(' × ')} m)` : ''}`);
}

// ── preview ──────────────────────────────────────────────
function render(name, camera) {
  if (!existsSync(join(dir, 'prop.glb'))) throw new Error('prop.glb가 없습니다 — 먼저 build를 하세요');
  mkdirSync(JOBS, { recursive: true });
  const out = join(PV, `${name}.png`);
  if (existsSync(out)) rmSync(out);
  const look = J(join(dir, 'prop_look.json'), {});
  const job = { op: 'shot', model: rel(join(dir, 'prop.glb')), appearance: 'material', width: 800, height: 800, fps: 24, floor: true, passes: ['rgb'],
    background: { top: [60, 62, 68], horizon: [90, 92, 98], bottom: [40, 40, 44] }, ...look, output: rel(out), frame: 0, camera };
  const file = join(JOBS, `${name}.json`);
  writeFileSync(file, JSON.stringify(job, null, 1));
  const j = JSON.parse(execFileSync(T.formframe, ['shot', '--auto-start', '--json', file], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  if (j.error) throw new Error(`${name}: ${j.error}`);
  return out;
}

async function preview() {
  const [w, d, h] = Array.isArray(P.SIZE) ? P.SIZE : [0.5, 0.5, 0.5];
  const fov = 30, R = Math.max(w, d, h) * 0.75 / Math.tan(((fov / 2) * Math.PI) / 180) + Math.max(w, d) / 2;
  const c = [0, 0, h / 2];
  const at = (az, el = 8) => {
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    return { pos: toGl([c[0] + Math.sin(a) * R * Math.cos(e), c[1] + Math.cos(a) * R * Math.cos(e), c[2] + R * Math.sin(e)]), target: toGl(c), fov_deg: fov };
  };
  // 앞 = +y 쪽에서 본 것
  const views = [['앞', 0], ['오른쪽', 90], ['뒤', 180], ['왼쪽', 270]].map(([n, az]) => ({ label: n, img: render(`turn_${az}`, at(az)) }));
  const q = { label: '3/4 위에서', img: render('three_quarter', at(35, 30)) };
  const refs = (Array.isArray(P.REFS) ? P.REFS : []).filter((p) => { const ok = existsSync(p); if (!ok) warn.push(`REFS 이미지가 없음: ${p}`); return ok; });
  if (!refs.length) warn.push('REFS가 없음 — 레퍼런스와 나란히 볼 수 없어요');
  const { openBrowser, fileUrl } = await import('./lib/browser.mjs');
  const E = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const cell = (t, wide = false) => `<div class="t${wide ? ' w' : ''}"><img src="${fileUrl(t.img)}"><b>${E(t.label)}</b></div>`;
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#222;width:1612px;display:grid;grid-template-columns:repeat(5,316px);gap:8px;padding:8px;box-sizing:border-box;font:14px "Malgun Gothic",sans-serif}
.t{background:#000}.t img{width:100%;display:block}.w{grid-column:1 / -1}.w img{max-height:520px;object-fit:contain}b{display:block;color:#fff;padding:4px 8px;background:#111}</style>
${refs.map((r) => cell({ img: r, label: `레퍼런스 — ${r.split(/[\\/]/).pop()}` }, true)).join('')}${[...views, q].map((t) => cell(t)).join('')}`;
  const b = await openBrowser();
  try {
    const page = join(b.tmp, 'prop_sheet.html');
    writeFileSync(page, html, 'utf8');
    await b.goto(fileUrl(page), { width: 1612, height: 50 });
    await b.shot(join(PV, 'sheet.jpg'), { format: 'jpeg', quality: 85, fullPage: true });
  } finally { await b.close(); }
  copyFileSync(q.img, join(dir, 'thumbnail.png'));
  console.log(`확인 렌더: ${join(PV, 'sheet.jpg')} — 네 방향 + 3/4${refs.length ? ` + 레퍼런스 ${refs.length}장` : ''}`);
}

const STEPS = { build, preview };
const order = step === 'all' ? ['build', 'preview'] : [step];
for (const s of order) {
  if (!STEPS[s]) { console.error(`모르는 단계: ${s}`); process.exit(2); }
  const t0 = Date.now();
  await STEPS[s]();
  console.log(`[${s}] ${((Date.now() - t0) / 1000).toFixed(1)}초`);
}
console.log(warn.length ? `확인 필요 ${warn.length}건:\n  - ${[...new Set(warn)].join('\n  - ')}` : '확인 필요: 없음');
