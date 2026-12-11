// 시작: 씬 데이터셋 하나로 작업 폴더를 만들고 콘티 합본 · 자료 목록 · 글 보드까지 한 번에 돌린다.
//
//   node start.mjs <데이터셋 폴더> [작업 폴더를 만들 곳 — 기본: 지금 폴더]
//
// 작업 폴더 이름은 씬 번호(예: S38). 데이터셋 경로의 "S#38"이나 콘티 제목에서 읽는다.
// 이미 있는 작업 폴더면 작업자가 고친 파일(cuts.json, scene.json, direction.md, worklog.md, frames/)은 건드리지 않는다.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [dsArg, baseArg = '.'] = process.argv.slice(2);
if (!dsArg) { console.error('사용법: node start.mjs <데이터셋 폴더> [작업 폴더를 만들 곳]'); process.exit(2); }
const ds = resolve(dsArg), base = resolve(baseArg);
if (!existsSync(ds)) { console.error(`데이터셋 폴더가 없습니다: ${ds}`); process.exit(1); }

// ── 데이터셋 점검 ─────────────────────────────────────────
const top = readdirSync(ds, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
const NEED = [
  ['콘티', /^콘티|conti/i, '1단계 콘티 합본을 할 수 없음 — 시작할 수 없습니다'],
  ['캐릭터', /^캐릭터|character/i, '연출 기준서 인물 표·그림의 인물 참조가 없음'],
  ['배경', /^배경|background|^bg$/i, '공간·방향별 배경과 블록아웃 공간을 잡을 수 없음'],
  ['프랍', /^프랍|prop/i, '소품은 콘티 설명만 보고 그리게 됨'],
];
const missing = NEED.filter(([, re]) => !top.some(f => re.test(f)));
if (missing.some(([n]) => n === '콘티')) {
  console.error(`데이터셋에 콘티 폴더가 없습니다: ${ds}`);
  process.exit(1);
}

// ── 씬 번호 → 작업 폴더 ───────────────────────────────────
const fromPath = [...ds.matchAll(/(?:^|[^A-Za-z])S\s*#?\s*(\d+[A-Z]?)(?![0-9])/gi)].at(-1)?.[1];   // 경로에서 마지막 S#38
let scene = fromPath ? `S${fromPath}` : null;
let work = join(base, scene ?? '_새씬');
const isNew = !existsSync(join(work, 'cuts.json'));
mkdirSync(work, { recursive: true });

function run(script, args) {
  const r = spawnSync(process.execPath, [join(here, script), ...args], { encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(`${script} 실패 (코드 ${r.status})\n${r.stderr || r.stdout}`);
    process.exit(1);
  }
  return r.stdout.trim();
}

// ── 1. 콘티 합본 ─────────────────────────────────────────
const contiOut = run('conti.mjs', [ds, work]);
const conti = JSON.parse(readFileSync(join(work, 'conti.json'), 'utf8'));
if (!scene && conti.scene) {                       // 경로에 씬 번호가 없으면 콘티 제목에서
  scene = conti.scene;
  const target = join(base, scene);
  if (!existsSync(target)) { renameSync(work, target); work = target; }
  else console.log(`(${scene} 폴더가 이미 있어 ${work}에 만들었습니다)`);
}

// ── 2. scene.json 틀 ─────────────────────────────────────
const scenePath = join(work, 'scene.json');
if (!existsSync(scenePath)) {
  writeFileSync(scenePath, JSON.stringify({ title: conti.title || scene || '', dataset: ds, notes: {}, arrows: {} }, null, 1), 'utf8');
} else {
  const sc = JSON.parse(readFileSync(scenePath, 'utf8'));
  if (sc.dataset !== ds) { sc.dataset = ds; writeFileSync(scenePath, JSON.stringify(sc, null, 1), 'utf8'); }
}

// ── 3. 자료 목록·시트 ────────────────────────────────────
const assetsOut = run('assets.mjs', [ds, work]);

// ── 4. 글 보드 (그림 없이 컷 표만 보이는 보드) ─────────────
const boardOut = run('board.mjs', [work]);

// ── 요약 ────────────────────────────────────────────────
const has = f => existsSync(join(work, f));
console.log(`${isNew ? '새 작업 폴더' : '기존 작업 폴더'}: ${work}`);
console.log(`데이터셋: ${ds}`);
if (missing.length) console.log(`데이터셋에 없는 폴더:\n${missing.map(([n, , why]) => `  - ${n}: ${why}`).join('\n')}`);
console.log('\n[콘티 합본]\n' + contiOut);
console.log('\n[자료 목록]\n' + assetsOut);
console.log('\n[글 보드]\n' + boardOut);
console.log('\n[다음]');
const allCuts = JSON.parse(readFileSync(join(work, 'cuts.json'), 'utf8')).cuts, lined = allCuts.filter(c => c.perf?.line).length;
console.log(`  대사 배정: ${lined ? `${lined}/${allCuts.length}숏 적혀 있음 (대사 없는 숏은 —)` : '아직 — Claude가 1차 배정'}`);
console.log(`  연출 기준서: ${has('direction.md') ? '있음' : '아직 — Claude가 1차본 작성'}`);
console.log(`  작업 기록: ${has('worklog.md') ? '있음' : '아직 — Claude가 작성'}`);
