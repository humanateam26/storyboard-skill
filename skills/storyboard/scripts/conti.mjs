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
//   SHOT + Size/mm/초 → 카메라,  SHOT + Preset/Primary Focus/DOF → DOF,  SHOT + Performance beat → 연기
//   한 표에 여러 종류의 칸이 함께 있어도 된다(예: Size·mm·Move·DOF·연기·대사·초). 한 종류만 적힌
//   전용 표가 따로 있으면 파일 순서와 상관없이 전용 표가 이기고, 합쳐진 표는 비어 있는 값만 채운다.
//   합쳐진 표가 여러 문서에 있으면(수정안 v1·v2) 뒤에 읽은 문서의 값을 쓰고 섞지 않는다.
//   DOF 칸이 "D03 f/4 · 인물(Follow)"처럼 합쳐져 있으면 프리셋·조리개·초점·무빙을 나눠 읽는다.
//   대사 칸이 있으면 perf.line에 그대로 넣는다.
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
    else if (c === 'dof' || c === '심도') map.dof = i;
    else if (c.includes('performance') || c.includes('연기')) map.beat = i;
    else if (c === 'move' || c === '움직임' || c.includes('movement') || c === '무빙') map.move = i;
    else if (c === '대사' || c === 'line' || c === 'dialogue') map.line = i;
    else (map.extra ??= []).push(i);
  });
  return map;
}
const hasDofCols = map => map.preset !== undefined || map.focus !== undefined || map.dof !== undefined;
// 화면(desc)만 있어도 카메라 표. Move만 있고 DOF 칸이 없어도 카메라 표.
const hasCameraCols = map => map.size !== undefined || map.mm !== undefined || map.sec !== undefined || map.desc !== undefined || (map.move !== undefined && !hasDofCols(map));
// Move 칸은 size/mm/sec가 있을 때, 또는 DOF 칸이 없을 때만 카메라 몫. DOF 표의 Movement는 DOF에 남는다.
const moveToCamera = map => map.size !== undefined || map.mm !== undefined || map.sec !== undefined || !hasDofCols(map);
const hasPerfCols = map => map.beat !== undefined;
const tableKinds = map => {
  const out = [];
  if (hasCameraCols(map)) out.push('camera');
  if (hasDofCols(map)) out.push('dof');
  if (hasPerfCols(map)) out.push('perf');
  return out;
};
function kindOf(map) {
  if (map.cut === undefined) return null;
  if (map.beat !== undefined) return 'perf';
  if (hasDofCols(map)) return 'dof';
  if (hasCameraCols(map)) return 'camera';
  return null;
}
// 합쳐진 DOF 칸: "D03 f/4 · 인물(Follow)" → preset, f, focus, move. 없는 부분은 빈 문자열.
function parseDofCell(cell) {
  let rest = norm(String(cell ?? ''));
  const take = re => { const m = rest.match(re); if (!m) return ''; rest = rest.slice(m[0].length); return m[1]; };
  const preset = take(/^(D\d{2})(?!\d)/i).toUpperCase();
  const f = take(/^[\s·,|]*(f\/[^\s·,|]+)/i);
  let focus = rest.replace(/^[\s·,|:–-]+/, '');
  const m = focus.match(/\s*\(([A-Za-z][A-Za-z ]*)\)$/);
  if (m) focus = focus.slice(0, m.index);
  return { preset, f, focus, move: m ? m[1].trim() : '' };
}
// 비어 있는 값만 채운다
function fillMissing(cur, add) {
  const out = { ...(cur || {}) };
  for (const [k, v] of Object.entries(add)) if (v !== undefined && (out[k] === undefined || out[k] === null || out[k] === '')) out[k] = v;
  return out;
}
const isStaticMove = move => /^static(?:\s*\([^()]*\))?$/i.test(move);

const sources = [], shots = new Map(), parts = [], checks = [];
const presets = {}, lenses = [], principles = {}, subtotals = [];
const combined = new Map();   // 숏 → { camera?, dof?, perf? }: 여러 종류가 합쳐진 표의 값 { file, values }
const lines = new Map();      // 숏 → 대사 칸 값
const docCount = { camera: [0, 0], dof: [0, 0], perf: [0, 0] };   // 종류별 [전용 표 문서, 합쳐진 표 문서] 수
let sceneTitle = '';
let fallbackSceneTitle = '';

for (const file of files) {
  const blocks = /\.md$/i.test(file) ? readMd(file) : readDocx(file);
  const src = { file: basename(file), kind: null, title: '' };
  const kindSet = new Set(), own = new Set(), mixed = new Set();
  const docParas = [];
  let docHasTable = false;
  let part = null, before = [];                // 첫 파트 전 문단 = 문서의 원칙·설명
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    if (b.type === 'p') {
      docParas.push(b.text);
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
    docHasTable = true;
    const kinds = tableKinds(map);
    if (kindSet.size && kinds.every(k => !kindSet.has(k))) {
      const had = Object.keys(KINDS).filter(k => kindSet.has(k)).map(k => KINDS[k]).join('·');
      checks.push(`${src.file}: 한 문서에 다른 종류의 표가 섞여 있음(${had}·${KINDS[kind]})`);
    }
    for (const k of kinds) { kindSet.add(k); (kinds.length > 1 ? mixed : own).add(k); }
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
      const cameraValues = () => ({ size: v('size'), mm: v('mm'), move: moveToCamera(map) ? v('move') : undefined, desc: v('desc'), sec: v('sec') });
      const dofValues = () => {
        const toCam = moveToCamera(map);
        if (map.dof !== undefined) {
          const cp = parseDofCell(r[map.dof]);
          const dp = map.preset !== undefined ? v('preset') : undefined;
          const df = map.focus !== undefined ? v('focus') : undefined;
          const colMove = map.move !== undefined ? v('move') : undefined;
          return {
            preset: dp || cp.preset,
            f: cp.f,
            focus: df || cp.focus,
            move: cp.move || (toCam ? '' : (colMove ?? '')),
          };
        }
        const move = toCam ? (map.move !== undefined ? '' : undefined) : v('move');
        return { preset: v('preset'), focus: v('focus'), move };
      };
      const perfValues = () => {
        const beat = v('beat') || '';
        return { beat, level: (beat.match(/\bP([0-5])\b(?!.*\bP[0-5]\b)/) || [])[1] ?? null };
      };
      const values = { camera: cameraValues, dof: dofValues, perf: perfValues };
      if (kinds.length === 1) {
        if (s[kind]) checks.push(`${cut}: ${KINDS[kind]} 콘티에 두 번 나옴 — 뒤의 것을 씀`);
        s[kind] = values[kind]();
      } else {
        const c = combined.get(cut) ?? {};
        combined.set(cut, c);
        // 같은 문서의 다른 표는 서로 채우고, 다른 문서(v1·v2)는 뒤의 것으로 통째로 바꾼다
        for (const k of kinds) c[k] = { file, values: c[k]?.file === file ? fillMissing(values[k](), c[k].values) : values[k]() };
      }
      if (map.line !== undefined) lines.set(cut, v('line'));
      if (extra.length) (s.extra ??= {})[kind] = Object.fromEntries(extra);
    }
  }
  if (!docHasTable) checks.push(`${src.file}: 숏 표를 찾지 못함 — 콘티 형식이 다를 수 있음`);
  else (principles[src.kind] ??= []).push(...before);
  if (docHasTable && !fallbackSceneTitle) {
    for (const p of docParas) {
      if (p.length > 120) continue;
      const m = /(?:^|[^A-Za-z])(S#?\s*\d+[A-Z]?)(?![0-9A-Za-z])/i.exec(p);
      if (!m) continue;
      const start = m.index + (m[0].length - m[1].length);
      let rest = p.slice(start + m[1].length).replace(/\s*콘티.*$/i, '').replace(/^[\s|:·\-–—]+/, '').trim();
      if (!rest) continue;
      const code = m[1].replace(/\s+/g, '').replace(/^S#?/i, 'S');
      fallbackSceneTitle = `${code} | ${rest}`;
      break;
    }
  }
  for (const k of own) docCount[k][0]++;
  for (const k of mixed) if (!own.has(k)) docCount[k][1]++;
  const kindsOut = Object.keys(KINDS).filter(k => kindSet.has(k));
  sources.push({ file: src.file, kind: src.kind, title: src.title, ...(kindsOut.length > 1 ? { kinds: kindsOut } : {}) });
}
if (!sceneTitle && fallbackSceneTitle) sceneTitle = fallbackSceneTitle;

// 합쳐진 표의 값은 전용 표가 비워 둔 곳만 채운다
for (const s of shots.values()) {
  for (const [k, c] of Object.entries(combined.get(s.cut) ?? {})) s[k] = fillMissing(s[k], c.values);
  if (lines.has(s.cut)) (s.perf ??= { beat: '', level: null }).line = lines.get(s.cut);
}

const srcKinds = s => s.kinds ?? (s.kind ? [s.kind] : []);
const srcHasKind = (s, k) => srcKinds(s).includes(k);
// 종류별 문서가 하나씩 있는지
for (const k of Object.keys(KINDS)) {
  const [only, mix] = docCount[k], n = only + mix;
  if (!n) checks.push(`${KINDS[k]} 콘티가 없음`);
  if (n > 1) checks.push(`${KINDS[k]} 콘티가 ${n}개 — ${only === 1 ? '따로 적힌 문서의 값을 쓰고 합쳐진 표로는 빈칸만 채움' : '뒤에 읽은 값이 앞의 값을 덮음'}`);
}

// DOF 프리셋 설명 문단: "D03: 전경 통행인 Soft, 배경 식별 가능. D05~06: 전후경 OOF 및 Bokeh."
// 합쳐진 표 문서는 대표 종류가 perf/camera여서 설명 문단이 principles.dof가 아닌 곳에 있을 수 있으니 모든 원칙 문단을 본다.
for (const arr of Object.values(principles)) {
  if (!Array.isArray(arr)) continue;
  for (const p of arr) {
    if (typeof p !== 'string') continue;
    for (const m of p.matchAll(/\bD(\d{2})(?:\s*[~–-]\s*D?(\d{2}))?\s*:\s*([^.]+)\./g)) {
      const [a, b] = [+m[1], +(m[2] ?? m[1])];
      for (let k = a; k <= b; k++) {
        const key = `D${String(k).padStart(2, '0')}`;
        if (presets[key]) presets[key].note = norm(m[3]);
      }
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
  if (s.dof?.preset && presets[s.dof.preset]) {
    const pr = presets[s.dof.preset];
    if (!s.dof.f) s.dof.f = pr.f;
    if (!s.dof.depth) s.dof.depth = pr.depth;
    if ('note' in pr && !s.dof.note) s.dof.note = pr.note;
  }
  s.missing = Object.keys(KINDS).filter(k => sources.some(x => srcHasKind(x, k)) && !s[k]).map(k => KINDS[k]);
  if (s.missing.length) checks.push(`${s.cut}: ${s.missing.join('·')} 콘티에 없음`);
  s.moving = !!s.camera?.move && !isStaticMove(s.camera.move);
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
  perf: { act: s.perf?.beat ?? '', level: s.perf?.level ?? null, line: s.perf?.line ?? '' },
});
const report = [];
if (!existsSync(cutsPath)) {
  writeFileSync(cutsPath, JSON.stringify({ scene: conti.scene, parts: parts.map(p => ({ range: p.range, title: p.title })), cuts: list.map(toCut) }, null, 1), 'utf8');
  const lined = list.filter(s => s.perf?.line && !/^[—–-]$/.test(s.perf.line)).length;
  if (lined) report.push(`cuts.json 새로 만듦 — 대사(perf.line)는 콘티 대사 칸에서 ${lined}숏 채움.`);
  else report.push('cuts.json 새로 만듦 — 대사(perf.line)는 비어 있음. 파트 메모의 대사를 숏에 배정해야 함.');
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
console.log(`문서: ${sources.map(s => `${srcKinds(s).map(k => KINDS[k] ?? '?').join('·') || '?'}=${s.file}`).join(', ')}`);
console.log(`숏 ${list.length}개, 파트 ${parts.length}개, 전체 ${conti.total}, 무빙 ${list.filter(s => s.moving).length}개`);
for (const p of parts) {
  const ps = list.filter(s => s.part === p.range);
  console.log(`  CUT ${p.range} ${p.title}: ${ps.length}숏 ${ps.reduce((a, s) => a + (s.dur ?? 0), 0)}초 (${ps[0]?.cut}–${ps.at(-1)?.cut})`);
}
console.log(checks.length ? `확인 필요 ${checks.length}건:\n  - ${checks.join('\n  - ')}` : '확인 필요: 없음');
console.log(report.join('\n'));
