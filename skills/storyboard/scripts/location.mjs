// 장소 판: 장소의 원본(source/env.mjs)으로 3D 세트를 빌드하고 확인 렌더를 만든다.
//
//   node location.mjs <판 폴더> <단계>
//
// <판 폴더>는 작품/_locations/LOC-NN/draft(만드는 중) 또는 v00N. 그 안의 source/env.mjs가 원본이다.
//
// 단계
//   build     source/env.mjs → env.glb · env_id.glb · env_look.json · zones.json · env_plan.json · env_build.json(원본 해시)
//   plan      위에서 본 렌더를 평면도와 나란히                  → plan.png, preview/plan_sheet.jpg
//   preview   위에서 본 것 · 동서남북 · VIEWS 시점 렌더 + 원화 대조 → preview/*.png, preview/sheet.jpg, thumbnail.png
//   all       build → plan → preview
//   start     source/env.mjs가 없을 때 예시(<스킬>/templates/location_env.mjs)를 복사해 시작 (새 장소)
//   spec      forma 문법 설명(기본 + 주제별)을 출력
//
// source/env.mjs가 내보내는 것 (좌표는 블록아웃과 같다: x=동, y=북, z=위, m. 방위 0=북·90=동)
//   buildEnv({add, f, toGl, MAT}) → { look }   공간 모델(add로 forma 줄 추가). look은 FormFrame 조명·배경·재질 설정
//   ZONES     [{ name, at:[x,y], r, z? }]       구역 위치. 이름은 direction.md "방위와 구역"과 똑같이
//   PLAN      { center:[x,y], height, fov? }     위에서 보는 카메라(배치도·블록아웃 plan 단계가 같이 씀)
//   선택:
//   ALPHA     { 재질 이름: 불투명도 }             유리 등 (기본 { glass: 0.16 })
//   VIEWS     [{ name, pos:[x,y,z], tgt:[x,y,z], mm?, ref? }]
//             원화와 대조할 시점. ref = 그 시점의 배경 원화(절대 경로). 원화 속 위치를 추정해 맞춘다
//   FLOORPLAN 평면도 이미지 경로(절대 경로, 없으면 판 폴더의 floorplan.png). 평면도가 없는 장소는 비워 둔다
//
// 장소 판은 씬과 따로다: 인물·군중·카메라는 씬 파일(blockout/scene.mjs)이 정하고, 앱이 판의 env.glb 등을
// 씬의 blockout/assets/로 복사해 블록아웃이 그대로 쓴다.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensureTools } from './blockout/lib/tools.mjs';
import { f, MAT, toGl, formaRunner } from './blockout/lib/forma.mjs';
import { idify } from './blockout/lib/crowd.mjs';
import { vfov, W, HPX, FPS } from './blockout/lib/camera.mjs';

const [dirArg, step = 'all'] = process.argv.slice(2);
if (!dirArg) { console.error('사용법: node location.mjs <판 폴더> <build|plan|preview|all|start|spec>'); process.exit(2); }
const dir = resolve(dirArg);
const srcPath = join(dir, 'source', 'env.mjs');
if (step === 'spec') {
  const { forma } = await ensureTools();
  const run = (args) => execFileSync(forma, ['spec', ...args], { encoding: 'utf8' });
  console.log(run([]));
  for (const t of ['scene', 'curves', 'deform', 'uv', 'remesh']) console.log(`\n── ${t}\n${run(['--topic', t])}`);
  console.log('\n── 이 스킬에서: 이름 = 식 | 변환 | mat(...) 한 줄을 buildEnv의 add()로 넣는다. _로 시작하는 이름은 임시(세트에 안 들어감). 예시: templates/location_env.mjs');
  process.exit(0);
}
if (step === 'start') {
  if (existsSync(srcPath)) { console.log(`이미 원본이 있습니다: ${srcPath}`); process.exit(0); }
  mkdirSync(join(dir, 'source'), { recursive: true });
  copyFileSync(new URL('../templates/location_env.mjs', import.meta.url), srcPath);
  console.log(`예시를 복사했습니다: ${srcPath} — 자료를 보고 고친 뒤 all을 돌리세요`);
  process.exit(0);
}
if (!existsSync(srcPath)) { console.error(`장소 원본이 없습니다: ${srcPath}`); process.exit(1); }
const L = await import(pathToFileURL(srcPath).href + `?t=${Date.now()}`);
if (typeof L.buildEnv !== 'function') { console.error('source/env.mjs에 buildEnv가 없습니다'); process.exit(1); }
const PV = join(dir, 'preview'), JOBS = join(PV, 'jobs');
const rel = (p) => p.replace(/\\/g, '/');
const J = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const warn = [];
const T = await ensureTools();
const planCam = () => ({ center: L.PLAN?.center ?? [0, 0], height: L.PLAN?.height ?? 60, fov: L.PLAN?.fov ?? 46 });

/** source/ 아래 .mjs·.js·.json 파일(경로 순)의 해시 */
function sourceHash() {
  const files = [];
  const walk = (rel) => {
    for (const e of readdirSync(join(dir, ...rel.split('/')), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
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
  const forma = formaRunner(T.forma, dir, L.ALPHA ?? { glass: 0.16 });
  const E = ['units("m")'];
  const env = L.buildEnv({ add: (s) => E.push(s), f, toGl, MAT }) ?? {};
  forma('env', E.join('\n') + '\n', false);
  forma('env_id', idify(E).join('\n') + '\n', false);
  for (const n of ['env.forma', 'env_id.forma']) if (existsSync(join(dir, n))) rmSync(join(dir, n));   // 원본은 source/, 결과는 glb
  writeFileSync(join(dir, 'env_look.json'), JSON.stringify(env.look ?? {}, null, 1));
  writeFileSync(join(dir, 'env_plan.json'), JSON.stringify(planCam(), null, 1));
  // zones.json: 위치(at·r·z)는 원본에서, 설명(방향·요약·먼 풍경 등)은 있던 것을 이름으로 이어받는다
  const zones = Array.isArray(L.ZONES) ? L.ZONES : [];
  if (!zones.length) warn.push('ZONES가 없음 — 앱 3D 화면에서 구역으로 갈 수 없어요');
  const old = Object.fromEntries((J(join(dir, 'zones.json'), []) ?? []).map((z) => [z.name, z]));
  const out = zones.map((z) => ({ ...(old[z.name] ?? {}), name: z.name, at: z.at, r: z.r, ...(z.z != null ? { z: z.z } : {}) }));
  for (const n of Object.keys(old)) if (!zones.some((z) => z.name === n)) warn.push(`구역 "${n}"이 원본 ZONES에서 빠짐 — zones.json에서도 뺌`);
  writeFileSync(join(dir, 'zones.json'), JSON.stringify(out, null, 2) + '\n');
  // 이 원본으로 빌드했다는 표시(앱이 "원본이 바뀐 뒤 빌드하지 않음"을 판단). 앱 서버의 sourceHash와 같은 계산
  writeFileSync(join(dir, 'env_build.json'), JSON.stringify({ source: sourceHash(), at: new Date().toISOString() }, null, 1));
  console.log(`세트: env.glb · env_id.glb, 구역 ${out.length}개`);
}

// ── 렌더 공통 ────────────────────────────────────────────
function render(name, camera, { width = W, height = HPX } = {}) {
  if (!existsSync(join(dir, 'env.glb'))) throw new Error('env.glb가 없습니다 — 먼저 build를 하세요');
  mkdirSync(JOBS, { recursive: true });
  const out = join(PV, `${name}.png`);
  if (existsSync(out)) rmSync(out);
  const job = { op: 'shot', model: rel(join(dir, 'env.glb')), appearance: 'material', width, height, fps: FPS, floor: false, passes: ['rgb'],
    ...J(join(dir, 'env_look.json'), {}), output: rel(out), frame: 0, camera };
  const file = join(JOBS, `${name}.json`);
  writeFileSync(file, JSON.stringify(job, null, 1));
  const j = JSON.parse(execFileSync(T.formframe, ['shot', '--auto-start', '--json', file], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  if (j.error) throw new Error(`${name}: ${j.error}`);
  return out;
}
const PW = 1600, PH = 1200;
function renderTop() {
  const { center, height, fov } = planCam();
  return render('top', { pos: toGl([center[0], center[1] - 0.1, height]), target: toGl([center[0], center[1], 0]), fov_deg: fov }, { width: PW, height: PH });
}
const floorplan = () => {
  const p = L.FLOORPLAN ? resolve(dir, L.FLOORPLAN) : join(dir, 'floorplan.png');
  return existsSync(p) ? p : null;
};

async function sheet(file, tiles, cols, tw) {
  const { openBrowser, fileUrl } = await import('./lib/browser.mjs');
  const E = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const cells = tiles.map((t) => t.img
    ? `<div class="t"><img src="${fileUrl(t.img)}"><b>${E(t.label)}</b></div>`
    : `<div class="t none"><span>${E(t.label)}</span></div>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#222;width:${tw * cols + 4 * (cols + 1)}px;display:grid;grid-template-columns:repeat(${cols},${tw}px);gap:4px;padding:4px;box-sizing:border-box;font:15px "Malgun Gothic",sans-serif}
.t{background:#000}.t img{width:100%;display:block;max-height:${tw}px;object-fit:contain}b{display:block;color:#fff;padding:4px 8px;background:#111}
.none{display:flex;align-items:center;justify-content:center;color:#888;min-height:${Math.round(tw * HPX / W)}px}</style>${cells}`;
  const b = await openBrowser();
  try {
    const page = join(b.tmp, 'sheet.html');
    writeFileSync(page, html, 'utf8');
    await b.goto(fileUrl(page), { width: tw * cols + 4 * (cols + 1), height: 50 });
    await b.shot(file, { format: 'jpeg', quality: 85, fullPage: true });
  } finally { await b.close(); }
}

// ── plan ─────────────────────────────────────────────────
async function plan() {
  const top = renderTop();
  copyFileSync(top, join(dir, 'plan.png'));
  const fp = floorplan();
  await sheet(join(PV, 'plan_sheet.jpg'), [
    { img: fp, label: fp ? `평면도 — ${fp.split(/[\\/]/).pop()}` : '평면도 없음 — 원화로 추정한 배치' },
    { img: top, label: '위에서 본 3D 세트' },
  ], 2, 800);
  console.log(`배치도: ${join(PV, 'plan_sheet.jpg')}${fp ? '' : ' (평면도 없음)'}`);
}

// ── preview ──────────────────────────────────────────────
async function preview() {
  const top = renderTop();
  const { center } = planCam();
  const eye = 1.6, fov24 = Math.round(vfov(24) * 100) / 100;
  const dirs = [['북', 0], ['동', 90], ['남', 180], ['서', 270]];
  const dirImgs = dirs.map(([n, az]) => {
    const r = (az * Math.PI) / 180;
    return { label: `가운데에서 ${n}쪽 (24mm, 눈높이)`, img: render(`dir_${az}`, { pos: toGl([center[0], center[1], eye]), target: toGl([center[0] + Math.sin(r) * 10, center[1] + Math.cos(r) * 10, eye]), fov_deg: fov24 }) };
  });
  const views = Array.isArray(L.VIEWS) ? L.VIEWS : [];
  const viewTiles = [];
  for (const [i, v] of views.entries()) {
    const name = `view_${String(i + 1).padStart(2, '0')}`;
    const img = render(name, { pos: toGl(v.pos), target: toGl(v.tgt), fov_deg: Math.round(vfov(v.mm ?? 24) * 100) / 100 });
    const ref = v.ref && existsSync(v.ref) ? v.ref : null;
    if (v.ref && !ref) warn.push(`VIEWS "${v.name}": 원화가 없음 ${v.ref}`);
    viewTiles.push({ img: ref, label: ref ? `원화 — ${v.name}` : `원화 없음 — ${v.name}` }, { img, label: `3D — ${v.name}` });
  }
  if (!views.length) warn.push('VIEWS가 없음 — 원화와 나란히 볼 시점이 없어요');
  const fp = floorplan();
  await sheet(join(PV, 'sheet.jpg'), [
    { img: fp, label: fp ? '평면도' : '평면도 없음 — 원화로 추정한 배치' }, { img: top, label: '위에서 본 3D 세트' },
    ...viewTiles,
    ...dirImgs,
  ], 2, 800);
  copyFileSync(viewTiles[1]?.img ?? dirImgs[2].img, join(dir, 'thumbnail.png'));
  copyFileSync(top, join(dir, 'plan.png'));
  console.log(`확인 렌더: ${join(PV, 'sheet.jpg')} — 시점 ${views.length}개 + 동서남북 + 위`);
}

const STEPS = { build, plan, preview };
const order = step === 'all' ? ['build', 'plan', 'preview'] : [step];
for (const s of order) {
  if (!STEPS[s]) { console.error(`모르는 단계: ${s}`); process.exit(2); }
  const t0 = Date.now();
  await STEPS[s]();
  console.log(`[${s}] ${((Date.now() - t0) / 1000).toFixed(1)}초`);
}
console.log(warn.length ? `확인 필요 ${warn.length}건:\n  - ${[...new Set(warn)].join('\n  - ')}` : '확인 필요: 없음');
