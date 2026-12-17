// 콘티 합본: 데이터셋의 콘티 docx 또는 md(카메라·DOF·연기)를 숏 단위로 합친다. md는 같은 머리글의 마크다운 표.
//
//   node conti.mjs <데이터셋 폴더 | 콘티 폴더> <작업 폴더>
//
// 만드는 것 (작업 폴더 안)
//   conti.json  콘티 원문을 구조화한 것. 실행할 때마다 다시 만든다(손대지 않는 원본).
//   cuts.json   작업용 컷 표. 없을 때만 conti.json에서 만든다. 이후 컷 나누기·합치기·대사 배정은 여기서 한다.
//               이미 있으면 덮어쓰지 않고 conti.json과 달라진 점만 알려 준다.
//
// 문서 종류는 파일명이 아니라 표 머리글로 알아낸다:
//   SHOT + Size/mm/Movement/초 → 카메라,  SHOT + Preset/Primary Focus → DOF,  SHOT + Performance → 연기
import { readdirSync, existsSync, mkdirSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { readDocx } from './lib/docx.mjs';
import { readMd } from './lib/md.mjs';

const [srcArg, workArg] = process.argv.slice(2);
if (!srcArg || !workArg) {
  console.error('사용법: node conti.mjs <데이터셋 폴더 | 콘티 폴더> <작업 폴더>');
  process.exit(2);
}
const contiDir = existsSync(join(srcArg, '콘티')) ? join(srcArg, '콘티') : srcArg;
// 콘티 문서: docx와 md. 숏 표(SHOT 머리글)가 없는 문서(시나리오 등)는 종류를 못 정해 숏에 섞이지 않는다
const files = readdirSync(contiDir).filter(f => /\.(docx|md)$/i.test(f) && !f.startsWith('~$')).map(f => join(contiDir, f));
if (!files.length) { console.error(`콘티 docx·md가 없습니다: ${contiDir}`); process.exit(1); }

const KINDS = { camera: '카메라', dof: 'DOF', perf: '연기' };
const norm = s => s.replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
const SHOT_RE = /^\d{1,3}-[A-Z]{1,2}\d?$/i;                       // 01-A, 12-C, 18-G
const PART_RE = /CUT\s*(\d+)\s*(?:[–\-~]\s*(\d+))?\s*\|\s*(.+)$/i;   // "2. CUT 4–8 | 등장과 위축"

// 머리글 → 필드
function columnMap(header) {
  const h = header.map(lc), map = {};
  h.forEach((c, i) => {
    if (c === 'shot' || c === '숏' || c === '샷') map.cut = i;
    else if (c === 'size' || c === '사이즈') map.size = i;
    else if (c === 'mm' || c.includes('렌즈')) map.mm = i;
    else if (c === '화면' || c.includes('description') || c === '내용') map.desc = i;
    else if (c === '초' || c === 'sec' || c.includes('duration') || c === '길이') map.sec = i;
    else if (c.includes('preset')) map.preset = i;
    else if (c.includes('focus') || c.includes('초점')) map.focus = i;
    else if (c.includes('performance') || c.includes('연기')) map.beat = i;
    else if (c.includes('movement') || c === '무빙') map.move = i;
    else (map.extra ??= []).push(i);
  });
  return map;
}
function kindOf(map) {
  if (map.cut === undefined) return null;
  if (map.beat !== undefined) return 'perf';
  if (map.preset !== undefined || map.focus !== undefined) return 'dof';
  if (map.size !== undefined || map.mm !== undefined || map.sec !== undefined) return 'camera';
  return null;
}

const sources = [], shots = new Map(), parts = [], checks = [];
const presets = {}, lenses = [], principles = {}, subtotals = [];
let sceneTitle = '';

for (const file of files) {
  const blocks = /\.md$/i.test(file) ? readMd(file) : readDocx(file);
  const src = { file: basename(file), kind: null, title: '' };
  let part = null, before = [];                // 첫 파트 전 문단 = 문서의 원칙·설명
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    if (b.type === 'p') {
      if (!sceneTitle && /^S#?\s*\d+/.test(b.text)) sceneTitle = b.text;
      if (!src.title && /conti/i.test(b.text)) src.title = b.text.split('\n').pop();
      const pm = b.text.match(PART_RE);
      if (pm && b.text.length < 80) {
        const range = pm[2] ? `${pm[1]}–${pm[2]}` : pm[1];
        part = parts.find(p => p.range === range);
        if (!part) { part = { range, title: norm(pm[3]), notes: {} }; parts.push(part); }
        continue;
      }
      const st = b.text.match(/^소계\s*(\d+(?:\.\d+)?)\s*초/);
      if (st && part) { subtotals.push({ part: part.range, sec: +st[1] }); continue; }
      if (part) (part.notes[src.kind || '?'] ??= []).push(b.text);
      else before.push(b.text);
      continue;
    }
    // 표
    const [header, ...rows] = b.rows;
    if (!header) continue;
    const map = columnMap(header);
    const kind = kindOf(map);
    if (!kind) {
      const h = header.map(lc);
      if (h[0].includes('preset') && rows.length) {            // DOF 프리셋 표
        for (const r of rows) presets[norm(r[0])] = { f: norm(r[1] || ''), depth: norm(r[2] || '') };
      } else if (h[0] === 'cam') {                               // 카메라 운용 표
        for (const r of rows) lenses.push({ cam: norm(r[0]), role: norm(r[1] || ''), mm: norm(r[2] || '') });
      } else (principles.tables ??= []).push({ file: src.file, rows: b.rows });
      continue;
    }
    if (src.kind && src.kind !== kind) checks.push(`${src.file}: 한 문서에 다른 종류의 표가 섞여 있음(${KINDS[src.kind]}·${KINDS[kind]})`);
    src.kind ??= kind;
    // 이 문서에서 파트 전에 나온 문단들의 종류를 이제 알았으니 옮긴다
    for (const p of parts) if (p.notes['?']) { (p.notes[kind] ??= []).push(...p.notes['?']); delete p.notes['?']; }
    for (const r of rows) {
      const cut = norm(r[map.cut] || '').toUpperCase();
      if (!SHOT_RE.test(cut)) { if (cut) checks.push(`${src.file}: 숏 번호로 읽을 수 없는 행 "${cut}"`); continue; }
      const s = shots.get(cut) ?? { cut, part: part?.range ?? null, order: shots.size };
      shots.set(cut, s);
      if (!s.part && part) s.part = part.range;
      const v = k => (map[k] === undefined ? undefined : norm(r[map[k]] || ''));
      const extra = (map.extra || []).map(i => [norm(header[i]), norm(r[i] || '')]).filter(([, x]) => x);
      if (s[kind]) checks.push(`${cut}: ${KINDS[kind]} 콘티에 두 번 나옴 — 뒤의 것을 씀`);
      if (kind === 'camera') s.camera = { size: v('size'), mm: v('mm'), move: v('move'), desc: v('desc'), sec: v('sec') };
      if (kind === 'dof') s.dof = { preset: v('preset'), focus: v('focus'), move: v('move') };
      if (kind === 'perf') {
        const beat = v('beat') || '';
        s.perf = { beat, level: (beat.match(/\bP([0-5])\b(?!.*\bP[0-5]\b)/) || [])[1] ?? null };
      }
      if (extra.length) (s.extra ??= {})[kind] = Object.fromEntries(extra);
    }
  }
  if (!src.kind) checks.push(`${src.file}: 숏 표를 찾지 못함 — 콘티 형식이 다를 수 있음`);
  else (principles[src.kind] ??= []).push(...before);
  sources.push(src);
}

// 종류별 문서가 하나씩 있는지
for (const k of Object.keys(KINDS)) {
  const n = sources.filter(s => s.kind === k).length;
  if (!n) checks.push(`${KINDS[k]} 콘티가 없음`);
  if (n > 1) checks.push(`${KINDS[k]} 콘티가 ${n}개 — 뒤에 읽은 값이 앞의 값을 덮음`);
}

// DOF 프리셋 설명 문단: "D03: 전경 통행인 Soft, 배경 식별 가능. D05~06: 전후경 OOF 및 Bokeh."
for (const p of principles.dof || []) {
  for (const m of p.matchAll(/\bD(\d{2})(?:\s*[~–-]\s*D?(\d{2}))?\s*:\s*([^.]+)\./g)) {
    const [a, b] = [+m[1], +(m[2] ?? m[1])];
    for (let k = a; k <= b; k++) {
      const key = `D${String(k).padStart(2, '0')}`;
      if (presets[key]) presets[key].note = norm(m[3]);
    }
  }
}

// 파트 제목("CUT 4–8 | 등장과 위축")이 없는 콘티(마크다운 등): 씬 전체를 파트 하나로 묶는다
if (!parts.length && shots.size) {
  const nums = [...shots.keys()].map(c => parseInt(c, 10)).filter(Number.isFinite);
  const range = nums.length ? (Math.min(...nums) === Math.max(...nums) ? `${Math.min(...nums)}` : `${Math.min(...nums)}–${Math.max(...nums)}`) : '1';
  const title = norm((sceneTitle.split('|')[1] ?? sceneTitle).trim()) || '전체';
  parts.push({ range, title, notes: {} });
  for (const s of shots.values()) s.part ??= range;
  for (const st of subtotals) st.part ??= range;
}

// 시간 계산 (카메라 콘티의 초)
const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`; };
let t = 0;
const list = [...shots.values()].sort((a, b) => a.order - b.order);
for (const s of list) {
  const sec = parseFloat(s.camera?.sec);
  s.dur = Number.isFinite(sec) ? sec : null;
  if (s.dur === null) checks.push(`${s.cut}: 길이(초)가 없음`);
  s.in = fmt(t); t += s.dur ?? 0; s.out = fmt(t);
  if (s.dof?.preset && presets[s.dof.preset]) Object.assign(s.dof, presets[s.dof.preset]);
  s.missing = Object.keys(KINDS).filter(k => sources.some(x => x.kind === k) && !s[k]).map(k => KINDS[k]);
  if (s.missing.length) checks.push(`${s.cut}: ${s.missing.join('·')} 콘티에 없음`);
  s.moving = !!s.camera?.move && !/^static$/i.test(s.camera.move);
  delete s.order;
}
for (const st of subtotals) {
  const sum = list.filter(s => s.part === st.part).reduce((a, s) => a + (s.dur ?? 0), 0);
  if (Math.abs(sum - st.sec) > 0.01) checks.push(`CUT ${st.part}: 숏 길이 합 ${sum}초 ≠ 콘티 소계 ${st.sec}초`);
}

const scene = (sceneTitle.match(/S#?\s*(\d+[A-Z]?)/i) || [])[1];
const conti = {
  scene: scene ? `S${scene}` : null, title: sceneTitle, total: fmt(t),
  sources, principles, presets, lenses, parts, checks, shots: list,
};

mkdirSync(workArg, { recursive: true });
writeFileSync(join(workArg, 'conti.json'), JSON.stringify(conti, null, 1), 'utf8');

// cuts.json: 작업용. 없을 때만 만든다.
const cutsPath = join(workArg, 'cuts.json');
const toCut = s => ({
  cut: s.cut, part: s.part, in: s.in, out: s.out, dur: s.dur, moving: s.moving,
  camera: { size: s.camera?.size ?? '', mm: s.camera?.mm ?? '', move: s.camera?.move ?? '', desc: s.camera?.desc ?? '' },
  dof: { preset: s.dof?.preset ?? '', f: s.dof?.f ?? '', depth: s.dof?.depth ?? '', note: s.dof?.note ?? '', focus: s.dof?.focus ?? '', move: s.dof?.move ?? '' },
  perf: { act: s.perf?.beat ?? '', level: s.perf?.level ?? null, line: '' },
});
const report = [];
if (!existsSync(cutsPath)) {
  writeFileSync(cutsPath, JSON.stringify({ scene: conti.scene, parts: parts.map(p => ({ range: p.range, title: p.title })), cuts: list.map(toCut) }, null, 1), 'utf8');
  report.push('cuts.json 새로 만듦 — 대사(perf.line)는 비어 있음. 파트 메모의 대사를 숏에 배정해야 함.');
} else {
  const cur = JSON.parse(readFileSync(cutsPath, 'utf8')).cuts || [];
  const curIds = new Set(cur.map(c => c.cut)), newIds = new Set(list.map(s => s.cut));
  const added = list.filter(s => !curIds.has(s.cut)).map(s => s.cut);
  const removed = cur.filter(c => !newIds.has(c.cut)).map(c => c.cut);
  const changed = [];
  for (const c of cur) {
    const s = list.find(x => x.cut === c.cut); if (!s) continue;
    const n = toCut(s), diff = [];
    for (const k of ['camera', 'dof']) for (const f of Object.keys(n[k])) if ((c[k]?.[f] ?? '') !== n[k][f]) diff.push(`${k}.${f}`);
    if ((c.perf?.act ?? '') !== n.perf.act) diff.push('perf.act');
    if (c.dur !== n.dur) diff.push('dur');
    if (diff.length) changed.push(`${c.cut}(${diff.join(', ')})`);
  }
  report.push('cuts.json 이미 있음 — 덮어쓰지 않음.');
  if (added.length) report.push(`콘티에만 있는 숏: ${added.join(' ')}`);
  if (removed.length) report.push(`cuts.json에만 있는 숏(나누기·합치기로 생겼거나 콘티에서 빠짐): ${removed.join(' ')}`);
  if (changed.length) report.push(`콘티와 값이 다른 숏: ${changed.join(' ')}`);
  if (!added.length && !removed.length && !changed.length) report.push('콘티와 차이 없음.');
}

console.log(`${conti.scene ?? '(씬 번호 못 찾음)'} ${sceneTitle}`);
console.log(`문서: ${sources.map(s => `${KINDS[s.kind] ?? '?'}=${s.file}`).join(', ')}`);
console.log(`숏 ${list.length}개, 파트 ${parts.length}개, 전체 ${conti.total}, 무빙 ${list.filter(s => s.moving).length}개`);
for (const p of parts) {
  const ps = list.filter(s => s.part === p.range);
  console.log(`  CUT ${p.range} ${p.title}: ${ps.length}숏 ${ps.reduce((a, s) => a + (s.dur ?? 0), 0)}초 (${ps[0]?.cut}–${ps.at(-1)?.cut})`);
}
console.log(checks.length ? `확인 필요 ${checks.length}건:\n  - ${checks.join('\n  - ')}` : '확인 필요: 없음');
console.log(report.join('\n'));
