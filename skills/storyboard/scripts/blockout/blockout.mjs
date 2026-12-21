// 블록아웃: 씬의 3D 배치(blockout/scene.mjs) + 컷 표(cuts.json)로 FormFrame 렌더를 만든다.
//
//   node blockout.mjs <작업 폴더> <단계> [--only 03-B,04-A] [--video] [--id] [--flat]
//
// 단계
//   tools     FormFrame·forma 준비(처음 한 번 받음, SHA-256 확인)
//   assets    인물 마네킹·소품·공간·군중 GLB      → blockout/assets/, blockout/out/crowd.json
//   check     렌더 전 콘티 대조표(서기/앉기·위치·소품) + 컷 연결(30도 법칙) → blockout/check.md
//   plan      위에서 본 배치도를 평면도와 나란히  → blockout/out/plan_check.jpg
//   shots     컷마다 시작(_a)·끝(_b) 스틸         → blockout/out/stills/, cameras.json
//             --video 무빙 MP4, --id 군중 ID 패스(그림 단계 엑스트라 판정용)
//   cams      렌더 없이 숏마다 카메라·인물 배치 계산 → --out <파일> (앱의 3D 뷰·"다시 렌더 필요" 판단용; jumps: 30도 법칙 점프 컷)
//   sheets    파트별 콘택트 시트                   → blockout/out/sheet_<파트>.jpg
//   cast      군중 한 명마다 엑스트라 시트 고정 배정 → blockout/crowd_cast.json
//   poses     관절 마네킹 설명서(관절·부호·범위, 자세 모음, 몸 기준점)를 출력. --sheet면 씬 인물마다 자세 모음 렌더 → blockout/out/poses_<인물>.png
//   all       assets → check → plan → shots → sheets → cast
//
// 씬 파일(blockout/scene.mjs)이 내보내는 것
//   CAST     { id: {label, kind:'M'|'F', H, build, color:[r,g,b]} }   주요 인물 체형·범례 색
//   STATES   { 상태: { loc?, cast: { id: {pos:[x,y], z, pose:'stand'|'sit', a, act?} }, props: { pid: {pos,z,rot} | {on, fwd, h} | {on, hand:'l'|'r'} } } }
//            act: 관절 마네킹 자세(references/figure.md). 'bow' 같은 자세 이름 또는 {is, j:{관절 각도}, reach:{hand_l|hand_r|foot_l|foot_r: 목표}, look, seat}
//                 목표: 내 몸 기준점('knee_l'), 인물 기준 [x,y,z], {prop:'bike', at:[x,y,z]}(소품 기준), {person:'YF', at:'chest'}, {world:[x,y,z]}
//                 look: 인물 id | 'prop:<id>' | [x,y,z](평면 좌표). 숏 하나만 바꾸려면 SHOTS의 at: { id: { act: ... } }
//            소품 {on, hand:'r'}: 그 인물의 오른손에 쥔다(손바닥 가운데가 소품 원점)
//            loc: 이 상태의 장소 코드(한 씬에 장소가 여럿일 때, 예 'LOC-03'). 없거나 기본 장소면 blockout/assets/env.glb,
//                 다른 장소면 blockout/assets/loc/<코드>/env.glb(앱이 장소 판에서 복사). 좌표는 그 장소의 좌표
//   SHOTS    { '03-B': { st, st2?, s, az|rel, H, dz, sx, sy, mv, fc, fc2, face, at, carry, props, pos, tgt, pov, aim } }
//            st2: 끝 상태(선택). 숏 안에서 소품·자세가 바뀌면(상자를 내림) 끝(_b)을 이 상태로 렌더 — 카메라가 고정이어도 _b를 만든다
//            st와 st2는 같은 장소여야 한다
//   CROWD    기본 장소의 군중 설정(lib/crowd.mjs 참고).  CROWDS { 'LOC-03': {...} }  다른 장소의 군중(선택)
//   buildEnv({add, f, toGl, MAT})  → { look, late? }   공간 모델(add로 forma 줄 추가). 선택:
//            씬에 장소 판이 연결돼 있으면(scene.json locations/location) 쓰지 않는다 — 공간은 장소 판의 env.glb를 그대로 쓴다
//   선택: SPACE{SEAT_H}, buildProps(forma, MAT), PROP_MODEL(pid), ALPHA, SIZE_H, DOF_N, VIEWS, PLAN{center, height}
//         FIGURE: 'box'면 예전 상자 마네킹(관절 없음, 서기·앉기만). 없으면 관절 마네킹
//         CAST 항목에 age(나이, 아이 비율), body{heads, legs, shoulders, hips, chest, belly, arms}, habit(모든 자세에 더할 관절 각도)
//         소품 라이브러리에서 연결한 소품(scene.json props { 소품 id: {id, version} })은 prop_<소품 id>.glb를 그대로 쓴다
//         (buildProps가 같은 이름을 만들어도 덮어쓰지 않고, PROP_MODEL보다 먼저)
//         PLAN이 없으면 장소 판의 env_plan.json(location.mjs build가 씀)을 쓴다
//   ZONES    [{ name, at:[x,y], r, z? }]   direction.md "방위와 구역"의 구역 위치(이름은 그 줄과 똑같이). 앱 3D 화면에서 구역을 누르면 그리로 간다
//   PROP_LABELS { pid: '한나 잔' }   소품 이름(선택). 앱이 숏의 시점 해석을 "한나 잔 · 서쪽에서"처럼 보여 줄 때 쓴다
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensureTools } from './lib/tools.mjs';
import { f, MAT, toGl, formaRunner } from './lib/forma.mjs';
import { person, eyeZ } from './lib/mannequin.mjs';
import { JOINTS, PRESETS, LANDMARKS, HANDS, resolveAct, solve, figureForma, figureName } from './lib/figure.mjs';
import { buildCrowd, idify } from './lib/crowd.mjs';
import { makeCamera, aperture, presetN, vfov, W, HPX, FPS } from './lib/camera.mjs';
import { cutJumps } from './lib/cuts.mjs';

const [workArg, step = 'all', ...rest] = process.argv.slice(2);
if (!workArg) { console.error('사용법: node blockout.mjs <작업 폴더> <tools|assets|check|plan|shots|cams|sheets|cast|all> [--only 03-B] [--video] [--id]'); process.exit(2); }
const work = resolve(workArg);
const B = join(work, 'blockout');
const opt = (k) => rest.includes(k);
const only = opt('--only') ? rest[rest.indexOf('--only') + 1].split(',') : null;
const scenePath = join(B, 'scene.mjs');
if (step !== 'tools' && !existsSync(scenePath)) { console.error(`씬 블록아웃 파일이 없습니다: ${scenePath}`); process.exit(1); }
const S = step === 'tools' ? {} : await import(pathToFileURL(scenePath).href);
const SEAT_H = S.SPACE?.SEAT_H ?? 0.42;
const ASSETS = join(B, 'assets'), OUT = join(B, 'out'), JOBS = join(B, 'shots');
const rel = (p) => p.replace(/\\/g, '/');
const J = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const warn = [];

// ── 장소: 상태마다 어느 장소 세트로 렌더하나 ─────────────────
// scene.json locations [{id, version, default}] (옛 형식 location {id, version} = 기본 장소 하나)
const SCN = J(join(work, 'scene.json'), {});
const LOCS = Array.isArray(SCN.locations) ? SCN.locations : SCN.location?.id ? [{ ...SCN.location, default: true }] : [];
const DEFAULT_LOC = (LOCS.find((l) => l.default) ?? LOCS[0])?.id ?? null;
const baseState = (st) => String(st).split('@')[0];
/** 상태의 장소 코드. 기본 장소면 null */
const locOf = (st) => { const l = S.STATES?.[st]?.loc ?? S.STATES?.[baseState(st)]?.loc; return l && l !== DEFAULT_LOC ? l : null; };
const envDir = (loc) => (loc ? join(ASSETS, 'loc', loc) : ASSETS);
const envOf = (st) => envDir(locOf(st));
const usedLocs = () => [...new Set(Object.keys(S.STATES ?? {}).map(locOf))];
/** [장소(null=기본), 군중 설정] */
const crowdConfigs = () => [[null, S.CROWD], ...Object.entries(S.CROWDS ?? {})].filter(([, c]) => c);
const hasCrowd = (loc) => (loc ? Boolean(S.CROWDS?.[loc]) : Boolean(S.CROWD) || existsSync(join(ASSETS, 'crowd.glb')));   // 군중 설정이 없는 옛 씬도 만들어 둔 crowd.glb는 쓴다
/** scene.json props: { 소품 id: { id: 'PRP-02', version: 1 } } — 소품 라이브러리에서 연결한 소품 */
const LIB_PROPS = SCN.props && typeof SCN.props === 'object' ? SCN.props : {};
const crowdJson = (loc) => join(OUT, loc ? `crowd_${loc}.json` : 'crowd.json');

const T = step === 'cams' || step === 'poses' && !opt('--sheet') ? {} : await ensureTools();   // cams·poses는 렌더하지 않음

// ── 인물 모델(관절 마네킹) ───────────────────────────────
// 평면 좌표 ↔ 인물 기준(x=자기 오른쪽, y=앞, z=위). 인물 원점 = pos, z, 방위 a
const BOX = S.FIGURE === 'box';
const toLocal = (c, w) => { const r = (c.a * Math.PI) / 180, dx = w[0] - c.pos[0], dy = w[1] - c.pos[1]; return [dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r), (w[2] ?? 0) - (c.z ?? 0)]; };
const toWorld = (c, l) => { const r = (c.a * Math.PI) / 180; return [c.pos[0] + l[0] * Math.cos(r) + l[1] * Math.sin(r), c.pos[1] - l[0] * Math.sin(r) + l[1] * Math.cos(r), (c.z ?? 0) + l[2]]; };
const FIG = new Map();   // 같은 입력이면 한 번만 푼다
const solving = new Set();
let CAM = null;          // makeCamera(소품 위치 계산)
/** 인물 하나의 자세를 푼다 → { name, text, s(풀린 자세), A } */
function figureOf(id, c, state, cast) {
  const key = JSON.stringify([id, state, c, Object.fromEntries(Object.entries(cast).map(([k, v]) => [k, [v.pos, v.z, v.a, v.pose, v.act]]))]);
  if (FIG.has(key)) return FIG.get(key);
  const who = `${S.CAST[id]?.label ?? id}(${state})`;
  if (solving.has(id)) throw new Error(`${who}: 자세 목표가 서로를 가리킴(${[...solving].join('→')}→${id})`);
  solving.add(id);
  try {
    const A = resolveAct(S.CAST[id], c);
    const act = typeof c.act === 'object' && c.act ? c.act : {};
    // 세상을 가리키는 목표·시선을 인물 기준 좌표로
    const dir = (v) => (v?.world ? toLocal({ pos: [0, 0], z: 0, a: c.a }, v.world) : v);   // 평면 방향 → 인물 기준
    const world = (t) => {
      const q = place(t);
      if (!q || Array.isArray(t) || typeof t !== 'object') return q;
      // 손바닥·손끝·팔꿈치 방향과 off(인물 기준)는 목표와 함께 넘긴다
      return { at: Array.isArray(q) ? q : q.at, off: t.off, palm: dir(t.palm), fingers: dir(t.fingers), elbow: dir(t.elbow) };
    };
    const place = (t) => {
      if (t && typeof t === 'object' && !Array.isArray(t)) {
        if (t.world) return toLocal(c, t.world);
        if (t.prop) {
          const p0 = S.STATES[state]?.props?.[t.prop] ?? S.STATES[baseState(state)]?.props?.[t.prop];
          if (!p0) { warn.push(`${who}: 목표 소품 ${t.prop}가 이 상태에 없음`); return null; }
          const hp = CAM.heldPos(p0, cast, state);
          const az = -((hp.rot ?? [0, -90, 0])[1]);
          return toLocal(c, toWorld({ pos: hp.pos, z: hp.z, a: az }, t.at ?? [0, 0, 0]));
        }
        if (t.person) {
          const o = cast[t.person];
          if (!o) { warn.push(`${who}: 목표 인물 ${t.person}가 이 상태에 없음`); return null; }
          const f2 = figureOf(t.person, o, state, cast);
          const at = t.at ?? 'chest';
          const lp = typeof at === 'string' ? f2.landmark(at) : at;
          return toLocal(c, toWorld(o, lp));
        }
      }
      return t;
    };
    const targets = {};
    for (const [k, t] of Object.entries(A.reach)) { const v = world(t); if (v) targets[k] = v; }
    let look = null;
    if (A.look) {
      const L0 = A.look;
      const wp = Array.isArray(L0) ? L0 : typeof L0 === 'string' && L0.startsWith('prop:') ? (() => { const p0 = S.STATES[state]?.props?.[L0.slice(5)]; if (!p0) return null; const hp = CAM.heldPos(p0, cast, state); return [...hp.pos, hp.z]; })()
        : cast[L0] ? toWorld(cast[L0], figureOf(L0, cast[L0], state, cast).s.eye) : null;
      if (!wp) warn.push(`${who}: 시선 대상 ${L0}를 찾지 못함`); else look = toLocal(c, wp);
    }
    const seatH = act.seat ?? SEAT_H;
    const s = solve(S.CAST[id], A, { who, seatH, targets, look });
    for (const w of s.warn) warn.push(w);
    const text = `units("m")\n${figureForma(id, s, S.CAST[id].color)}\n`;
    const out = { name: figureName(id, A, text), text, s, A, landmark: (n) => s.landmark(n) };
    FIG.set(key, out);
    return out;
  } finally { solving.delete(id); }
}
/** 이 인물이 이 상태에서 쓸 모델 이름 */
const charModel = (id, c, state, cast) => (BOX ? `char_${id}_${c.pose}` : figureOf(id, c, state, cast).name);
/** 모든 상태·숏에서 쓰는 인물 자세(assets가 만든다) */
function allFigures() {
  const cam = mkCam();
  const seen = new Map();
  const visit = (st, face, at) => { const cast = cam.castOf(st, face, at); for (const [id, c] of Object.entries(cast)) { const f2 = figureOf(id, c, st, cast); seen.set(f2.name, f2); } };
  for (const st of Object.keys(S.STATES)) visit(st);
  for (const o of Object.values(S.SHOTS ?? {})) for (const st of [o.st, o.st2]) if (st && S.STATES[st]) visit(st, o.face, o.at);
  return [...seen.values()];
}
const mkCam = () => (CAM = makeCamera(camOpts()));
/** makeCamera에 넘길 것: 눈 위치·손 위치를 관절 마네킹에서 */
function camOpts() {
  if (BOX) return S;
  return { ...S,
    eyeOf: (id, c, state, cast) => toWorld(c, figureOf(id, c, state, cast).s.eye),
    handOf: (id, side, c, state, cast) => toWorld(c, figureOf(id, c, state, cast).s.arms[side].grip) };
}

// ── 컷 표 + 씬 배치 → 샷 행 [id, size, mm, move, sec, dof, focus, state, o] ──
function shotRows() {
  const cuts = J(join(work, 'cuts.json'), null)?.cuts;
  if (!cuts) throw new Error('cuts.json이 없습니다 — 먼저 콘티 합본을 하세요');
  const rows = [];
  for (const c of cuts) {
    const o = S.SHOTS[c.cut];
    if (!o) { warn.push(`${c.cut}: 블록아웃 배치(SHOTS)가 없음`); continue; }
    if (!S.STATES[o.st]) { warn.push(`${c.cut}: 상태 ${o.st}가 STATES에 없음`); continue; }
    if (o.st2 && !S.STATES[o.st2]) { warn.push(`${c.cut}: 끝 상태 ${o.st2}가 STATES에 없음`); continue; }
    if (o.st2 && locOf(o.st) !== locOf(o.st2)) { warn.push(`${c.cut}: 시작 상태 ${o.st}와 끝 상태 ${o.st2}의 장소가 다름 — 한 숏은 한 장소에서`); continue; }
    rows.push([c.cut, c.camera.size, o.mm ?? parseFloat(c.camera.mm), c.camera.move, c.dur, c.dof.preset, c.dof.focus, o.st, o, c, o.st2 ?? null]);
  }
  for (const k of Object.keys(S.SHOTS)) if (!cuts.some((c) => c.cut === k)) warn.push(`${k}: SHOTS에는 있는데 컷 표에 없음`);
  // 샷별 소품 덮어쓰기(o.props, null이면 뺌): 상태를 복제해 그 샷에만 적용
  for (const sh of rows) {
    const o = sh[8];
    if (!o.props) continue;
    for (const i of [7, 10]) {   // 시작 상태, 끝 상태
      if (!sh[i]) continue;
      const k = `${sh[i]}@${sh[0]}`;
      S.STATES[k] = { ...S.STATES[sh[i]], props: { ...S.STATES[sh[i]].props, ...o.props } };
      for (const [pk, v] of Object.entries(o.props)) if (v === null) delete S.STATES[k].props[pk];
      sh[i] = k;
    }
  }
  return rows;
}

// ── assets ───────────────────────────────────────────────
function assets() {
  mkdirSync(ASSETS, { recursive: true }); mkdirSync(OUT, { recursive: true });
  const forma = formaRunner(T.forma, ASSETS, S.ALPHA ?? { glass: 0.16 });
  if (BOX) for (const [id, c] of Object.entries(S.CAST)) for (const pose of ['stand', 'sit'])
    forma(`char_${id}_${pose}`, `units("m")\n${person(id, c, pose, { name: id, c: c.color }, '', true, SEAT_H)}\n`);
  else {
    // 관절 마네킹: 쓰는 자세마다 하나. 지난번에 만든 자세 모델은 지운다(char_<id>_<자세>_<지문>)
    const figs = allFigures();
    const keep = new Set(figs.map((x) => x.name));
    for (const fn of readdirSync(ASSETS)) { const m = /^(char_.+_[0-9a-f]{6})(_occ)?\.(forma|glb)$/.exec(fn); if (m && !keep.has(m[1])) rmSync(join(ASSETS, fn)); }
    for (const x of figs) forma(x.name, x.text);
    console.log(`인물 자세 ${figs.length}개`);
  }
  // 소품 라이브러리에서 연결한 소품(scene.json props)은 앱이 복사해 두었으니 씬 파일의 buildProps가 덮어쓰지 않게 한다
  const linked = new Set(Object.keys(LIB_PROPS).map((pid) => `prop_${pid}`));
  S.buildProps?.((name, ...a) => (linked.has(name) ? console.log(`${name}.glb  (소품 라이브러리 — 그대로 씀)`) : forma(name, ...a)), MAT);
  // 공간: 씬 파일에 buildEnv가 있으면 여기서 만들고, 없으면 장소 판에서 복사된 env.glb를 쓴다
  const E = ['units("m")'];
  const env = S.buildEnv ? S.buildEnv({ add: (s) => E.push(s), f, toGl, MAT }) : null;
  if (env) writeFileSync(join(ASSETS, 'env_look.json'), JSON.stringify(env.look ?? {}, null, 1));
  for (const loc of usedLocs()) {
    if (!loc && env) continue;
    if (!existsSync(join(envDir(loc), 'env.glb'))) warn.push(`${loc ?? DEFAULT_LOC ?? '기본 장소'}: 공간 모델(${rel(join(envDir(loc), 'env.glb'))})이 없음 — 앱에서 장소를 연결하거나 씬 파일에 buildEnv를 쓰세요`);
  }
  for (const [loc, cfg] of crowdConfigs()) {
    const crowd = buildCrowd(cfg, { SEAT_H });
    console.log(`crowd${loc ? ` ${loc}` : ''}=${crowd.people.length} (자리를 다시 잡은 사람 ${crowd.relocated})`);
    if (!loc && env?.late) console.log(`late=${env.late(crowd.people.filter((q) => q.z === 0 && !q.hidden).map((q) => [q.x, q.y]))}`);
    writeFileSync(crowdJson(loc), JSON.stringify(crowd.people, null, 0).replace(/},{/g, '},\n{'));
    mkdirSync(envDir(loc), { recursive: true });
    const cf = loc ? formaRunner(T.forma, envDir(loc), S.ALPHA ?? { glass: 0.16 }) : forma;
    cf('crowd', crowd.lines.join('\n') + '\n', false);
    cf('crowd_id', idify(crowd.lines).join('\n') + '\n', false);
  }
  if (env) {
    forma('env', E.join('\n') + '\n', false);
    forma('env_id', idify(E).join('\n') + '\n', false);
  }
  for (const fn of readdirSync(ASSETS).filter((n) => /^(char|prop)_.*\.forma$/.test(n) && !n.includes('_occ') && !linked.has(n.replace('.forma', '')))) {
    const occ = readFileSync(join(ASSETS, fn), 'utf8').replace(/color=\([^)]*\)/g, 'color=(0,0,0)');
    forma(fn.replace('.forma', '_occ'), occ);
  }
}

// ── 렌더 공통 ────────────────────────────────────────────
// 소품 라이브러리에서 연결한 소품은 prop_<소품 id>.glb(앱이 복사), 나머지는 씬 파일 PROP_MODEL
const propModel = (pid) => (LIB_PROPS[pid] ? `prop_${pid}` : (S.PROP_MODEL ?? ((p) => `prop_${p}`))(pid));
function actorList(cam, state, cast) {
  const loc = locOf(state);
  const A = hasCrowd(loc) ? [{ label: 'crowd', model: rel(join(envDir(loc), 'crowd.glb')), offset: [0, 0, 0], rot_deg: [0, 0, 0] }] : [];
  CAM = cam;
  for (const [id, c] of Object.entries(cast)) A.push({ label: id, model: rel(join(ASSETS, `${charModel(id, c, state, cast)}.glb`)), offset: toGl([c.pos[0], c.pos[1], c.z]), rot_deg: [0, -c.a, 0] });
  for (const [pid, p0] of Object.entries(S.STATES[state].props ?? {})) {
    const p = cam.heldPos(p0, cast, state);
    A.push({ label: pid, model: rel(join(ASSETS, `${propModel(pid)}.glb`)), offset: toGl([p.pos[0], p.pos[1], p.z]), rot_deg: p.rot ?? [0, -90, 0] });
  }
  return A;
}
function render(job, name) {
  mkdirSync(JOBS, { recursive: true });
  if (!existsSync(job.model)) throw new Error(`${name}: 공간 모델이 없음 ${job.model} — 앱에서 장소를 연결하거나 assets를 먼저 하세요`);
  const file = join(JOBS, `${name}.json`);
  writeFileSync(file, JSON.stringify(job, null, 1));
  for (const o of [job.output, job.output.replace('.png', '_depth.png')]) if (existsSync(o)) rmSync(o);
  const j = JSON.parse(execFileSync(T.formframe, ['shot', '--auto-start', '--json', file], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  if (j.error) throw new Error(`${name}: ${j.error}`);
  return j;
}
const LOOK = (st) => (opt('--flat') ? { background: [20, 22, 40] } : J(join(envOf(st), 'env_look.json'), {}));

// ── 숏 한 줄의 카메라·인물 배치(렌더 없이). shots와 cams가 같이 쓴다 ──
function planShot(sh, cam) {
  const [id, size, mm, move, sec, dof, focus, state, o, , state2] = sh;
  const start = cam.frameCam(sh);
  const camEnd = cam.endCam(sh, start);
  const end = camEnd ?? (state2 ? start : null);   // 카메라 고정이어도 끝 상태가 있으면 끝(_b)을 렌더
  const stB = state2 ?? state;
  const cast = start.cast;
  const fov = Math.round(vfov(mm) * 100) / 100;
  const fcA = o.fc ?? (o.s ? (Array.isArray(o.s) ? o.s[0] : o.s) : 'tgt');
  const fcB = o.fc2 ?? fcA;
  const row = { id, size, mm, move, sec, dof, focus, state, ...(state2 ? { state2 } : {}), fov_v: fov };
  const variants = [{ tag: 'a', c: start, fc: fcA, st: state, cast }];
  if (end) {
    let cast2 = state2 ? cam.castOf(state2, o.face, o.at) : cast;
    if (o.carry) {   // 인물이 카메라와 같이 이동하는 샷: 끝 프레임에서 인물도 옮김
      const dx = end.pos[0] - start.pos[0], dy = end.pos[1] - start.pos[1];
      cast2 = { ...cast2 };
      for (const cid of o.carry) cast2[cid] = { ...cast2[cid], pos: [cast2[cid].pos[0] + dx, cast2[cid].pos[1] + dy] };
    }
    variants.push({ tag: 'b', c: end, fc: fcB, st: stB, cast: cast2 });
  }
  for (const v of variants) {
    v.F = cam.focusDist(v.fc, v.c.pos, v.c.tgt, v.st, v.cast);
    row[`cam_${v.tag}`] = { pos: v.c.pos.map((x) => +x.toFixed(2)), target: v.c.tgt.map((x) => +x.toFixed(2)), focus_m: +v.F.toFixed(2) };
  }
  return { row, start, end, camEnd, fov, variants };
}

// ── shots ────────────────────────────────────────────────
function shots() {
  const rows = shotRows();
  const cam = mkCam();
  const presets = J(join(work, 'conti.json'), {}).presets ?? {};
  const STILL = join(OUT, 'stills'), VID = join(OUT, 'video'), IDD = join(OUT, 'id');
  for (const d of [STILL, VID]) mkdirSync(d, { recursive: true });
  const idPass = opt('--id'), video = opt('--video');
  const camPath = join(OUT, 'cameras.json');
  const camRows = Object.fromEntries(J(camPath, []).map((r) => [r.id, r]));
  let done = 0;
  for (const sh of rows) {
    const [id, size, mm, move, sec, dof, , state, o, , state2] = sh;
    if (only && !only.includes(id)) continue;
    const { row, start, end, camEnd, fov, variants } = planShot(sh, cam);
    const frames = Math.round(sec * FPS);
    const N = S.DOF_N?.[dof] ?? presetN(presets[dof]?.f);
    const useDof = N < 8;   // 아주 깊은 심도(f/8 이상)는 블러 없이
    const keyA = { frame: 0, pos: toGl(start.pos), target: toGl(start.tgt), fov_deg: fov };
    const keyB = end ? { frame: frames - 1, pos: toGl(end.pos), target: toGl(end.tgt), fov_deg: fov, curve: 'ease_in_out' } : null;
    const base = { op: 'shot', model: rel(join(envOf(state), 'env.glb')), appearance: 'material', actors: actorList(cam, state, start.cast), width: W, height: HPX, fps: FPS, floor: false, passes: ['rgb', 'depth'], ...LOOK(state) };
    if (!end) for (const old of [join(STILL, `${id}_b.png`), join(STILL, `${id}_b_depth.png`), join(IDD, `${id}_b.png`)]) if (existsSync(old)) rmSync(old);   // 끝이 없어진 숏의 옛 끝 렌더
    for (const { tag, st, cast: cast2, F } of variants) {
      const key = tag === 'b' ? keyB : keyA;
      const job = { ...base, actors: actorList(cam, st, cast2), output: rel(join(STILL, `${id}_${tag}.png`)), frame: 0 };
      job.camera = { pos: key.pos, target: key.target, fov_deg: fov };
      if (useDof) job.dof = { focus_distance: Math.round(F * 100) / 100, aperture: Math.round(aperture(mm, N, F) * 1000) / 1000 };
      if (idPass) {
        mkdirSync(IDD, { recursive: true });
        Object.assign(job, { actors: job.actors.map((a) => ({ ...a, model: a.model.replace('.glb', a.label === 'crowd' ? '_id.glb' : '_occ.glb') })), model: rel(join(envOf(st), 'env_id.glb')), output: rel(join(IDD, `${id}_${tag}.png`)), passes: ['rgb'],
          background: { top: [0, 0, 0], horizon: [0, 0, 0], bottom: [0, 0, 0] }, tonemap: false, shadows: false, ssao: false });
        for (const k of ['dof', 'point_lights', 'spot_lights', 'material_overrides', 'material_keys', 'light_keys', 'bloom', 'tonemap_mode', 'exposure']) delete job[k];
        render(job, `${id}_${tag}_id`);
        continue;
      }
      render(job, `${id}_${tag}`);
    }
    if (video && !idPass && camEnd && !o.carry && !state2) {   // 영상은 카메라 무빙만(숏 안 상태 변화는 시작·끝 스틸로)
      const F0 = variants[0].F;
      const job = { ...base, passes: ['rgb'], width: 1260, height: 540, output: rel(join(VID, `${id}.mp4`)), start_frame: 0, end_frame: frames - 1, camera_keys: [keyA, keyB], camera_out: rel(join(VID, `${id}_camera.json`)) };
      if (useDof) job.dof = { focus_distance: Math.round(F0 * 100) / 100, aperture: Math.round(aperture(mm, N, F0) * 750) / 1000 };   // 영상은 가로 1260 = 스틸의 0.75배
      for (const fl of [job.output, job.camera_out]) if (existsSync(fl)) rmSync(fl);
      render(job, `${id}_video`);
    }
    if (!idPass) camRows[id] = row;
    done++;
    console.log(`${id} ${size} ${mm}mm ${move} → ${idPass ? 'ID' : end ? `시작·끝${state2 ? `(끝 상태 ${state2})` : ''}` : '시작'}`);
  }
  if (!idPass) writeFileSync(camPath, JSON.stringify(rows.map((r) => camRows[r[0]]).filter(Boolean), null, 1));
  console.log(`렌더 ${done}컷`);
}

// ── cams: 렌더 없이 지금 컷 표·씬 파일대로 숏마다 카메라·인물 배치를 계산 ──
// cameras.json(마지막 렌더)과 같은 모양 + actors_a/actors_b(렌더에 넣을 인물·소품). --out <파일>에 JSON으로 쓴다.
// 앱이 렌더 전에 3D 뷰에 보여 주고, cameras.json과 비교해 "다시 렌더 필요"를 판단할 때 쓴다.
// 숏의 시점 해석(SHOTS 값)을 이름과 함께: 앱이 "한나 · 정면에서 왼쪽 30° · 눈높이"처럼 읽어 보여 준다.
// facing = 이 숏 시작 때 그 인물이 보는 방위(face 반영). az가 있으면 rel = az - facing으로 읽는다.
function layoutOf(sh, cast) {
  const o = sh[8];
  const name = (r) => (typeof r !== 'string' ? null : r.startsWith('prop:') ? S.PROP_LABELS?.[r.slice(5)] ?? r.slice(5) : S.CAST?.[r]?.label ?? r);
  const subj = (r) =>
    Array.isArray(r) ? { kind: 'point', at: r }
      : r.startsWith('prop:') ? { kind: 'prop', label: name(r) }
      : { kind: 'person', label: name(r), facing: cast[r]?.a ?? null };
  const L = { subjects: o.s === undefined ? [] : (Array.isArray(o.s) ? o.s : [o.s]).map(subj) };
  for (const k of ['rel', 'az', 'dz', 'H', 'sx', 'sy', 'pos']) if (o[k] !== undefined) L[k] = o[k];
  if (o.tgt !== undefined) L.tgt = typeof o.tgt === 'string' ? name(o.tgt) : o.tgt;
  if (o.pov) L.pov = name(o.pov);
  if (o.aim) L.aim = name(o.aim);
  if (o.face) L.face = Object.entries(o.face).map(([id, a]) => ({ label: name(id), a }));
  if (o.at) L.at = Object.keys(o.at).map(name);
  if (o.carry) L.carry = o.carry.map(name);
  if (o.props) L.props = Object.entries(o.props).map(([id, v]) => ({ label: name('prop:' + id), removed: v === null }));
  return L;
}

function cams() {
  const rows = shotRows();
  const cam = mkCam();
  const out = [];
  for (const sh of rows) {
    if (only && !only.includes(sh[0])) continue;
    const { row, variants } = planShot(sh, cam);
    for (const v of variants) row[`actors_${v.tag}`] = actorList(cam, v.st, v.cast);
    if (sh[8].mm != null) row.layout_mm = sh[8].mm;   // 씬 파일이 렌즈를 정해 둠: 컷 표의 렌즈는 쓰이지 않음
    row.layout = layoutOf(sh, variants[0].cast);
    const loc = locOf(sh[7]);
    if (loc) row.loc = loc;   // 기본 장소가 아닌 숏만: 앱 3D 화면이 그 장소 세트로 바꾼다
    out.push(row);
  }
  const cast = Object.fromEntries(Object.entries(S.CAST ?? {}).map(([id, c]) => [id, c?.label ?? id]));   // 인물 id → 이름(앱의 숏 연결 점검)
  // 컷 연결(30도 법칙): 컷 표 순서대로 실제로 맞닿은 숏끼리만; 배치 없는 숏은 사슬을 끊는다. --only면 넣지 않는다
  const jumps = !only ? cutJumps(jumpInputs(out)) : null;
  const json = JSON.stringify({ shots: out, zones: Array.isArray(S.ZONES) ? S.ZONES : [], cast, ...(jumps ? { jumps } : {}), warnings: [...new Set(warn)] });
  const file = opt('--out') ? rest[rest.indexOf('--out') + 1] : null;
  if (file) writeFileSync(file, json, 'utf8'); else console.log(json);
}
/** cams 행(배치 있는 숏만)을 컷 표 순서로 펴서 cutJumps 입력으로. 배치·카메라가 없는 숏은 빈 칸으로 사슬을 끊는다. */
function jumpInputs(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const cuts = J(join(work, 'cuts.json'), null)?.cuts ?? [];
  return cuts.map((c) => {
    const r = byId.get(c.cut);
    const desc = c.camera?.desc;
    return r ? { id: c.cut, fov_v: r.fov_v, cam_a: r.cam_a, cam_b: r.cam_b, loc: r.loc, desc } : { id: c.cut, desc };
  });
}

// ── check: 렌더 전 콘티 대조 ──────────────────────────────
function check() {
  const rows = shotRows();
  const pose = { stand: '서기', sit: '앉기' };
  const lines = ['# 블록아웃 콘티 대조', '', '연기 콘티와 배치를 숏마다 나란히 놓은 표. ⚠는 자동으로 찾은 어긋남 후보(최종 판단은 Claude가 한 줄씩, 검수는 작업자가).',
    '소품 칸: 누구 손에 / 무릎 위 / 놓여 있음(가장 가까운 인물 기준, 0.6~1 m의 손 높이는 ⚠애매). 같은 상태를 여러 숏이 쓰면 그 숏들의 소품 위치는 모두 같다 — 숏 사이에 소품을 받거나 내려놓으면 상태를 나누고, 숏 안에서 바뀌면 끝 상태(st2)를 지정한다(끝 렌더 _b가 그 상태로 나옴).', '',
    '| 숏 | 상태 | 연기 콘티 | 피사체 배치 | 소품 | 확인 |', '|---|---|---|---|---|---|'];
  // 상태마다 쓰는 숏(소품 덮어쓰기 'S8@15-A'는 원래 상태로 묶음)
  const users = {};
  for (const sh of rows) (users[sh[7].split('@')[0]] ??= []).push(sh[0]);
  // 상태가 바뀌는 소품 동작(들다·내리다·받다·건네다·벗다 등). 잠들다·힘들다·흔들다·빠져들다·"모든"은 드는 동작이 아님
  const PROP_ACT = /(?<!잠|힘|흔|모|스며|빠져|접어|줄어|파고)(?:들어(?![오옴온올와왔가감간갈갔])|들[고며]|듦|든 )|내[려리]|내림|내[밀민]|받[아고는]|건네|넘겨|놓[아고는]|벗[고어]|쓰[고며]|꺼내|쥐[고며]|집[어고]|따르[고며는]|따름|마시|모금|건배|만[지짐]/g;
  // 동사 앞의 가장 가까운 낱말(부사는 건너뜀)이 몸 부위면 몸 동작: "입꼬리 천천히 내려감", "시선을 내리고", "손 들고"
  const BODY = /^(시선|눈|눈꼬리|눈썹|입꼬리|입가|고개|머리|손|손끝|어깨|팔|몸|허리|발)$/;
  const ADV = /^(천천히|살짝|조금|가볍게|크게|작게|조용히|살며시|다시|슬쩍|급히|빠르게|느리게|반|박자|바로|얼른|꼭|번쩍|높이|쭉|또|막|그대로)$|(히|게)$/;
  const PART = /(으로|로|을|를|이|가|은|는|도|에|만)$/;
  const isBodyVerb = (act, at) => {
    const clause = act.slice(0, at).split(/[,·/]/).pop().trim().split(/\s+/).filter(Boolean).reverse();
    for (const w of clause) { if (ADV.test(w)) continue; return BODY.test(w) || BODY.test(w.replace(PART, '')); }
    return false;
  };
  const propAct = (act) => [...act.matchAll(PROP_ACT)].find((x) => !isBodyVerb(act, x.index));
  // 소품이 어디 있나: 인물에 붙은 것(on)은 그 사람. 아니면 가장 가까운 사람과의 거리·높이로
  //   0.6 m 안 + 손 높이 = 손 / 무릎 높이 = 무릎, 0.6~1.0 m + 손 높이 = 애매(팔을 뻗어 내민 것일 수 있음), 나머지 = 놓임
  const where = (cam, props, cast) => props.map(([pid, p]) => {
    const hp = cam.heldPos(p, cast);
    let who = p.on, d = 0;
    if (!who) { d = Infinity; for (const [cid, cc] of Object.entries(cast)) { const dd = Math.hypot(cc.pos[0] - hp.pos[0], cc.pos[1] - hp.pos[1]); if (dd < d) { d = dd; who = cid; } } }
    if (!who) return `${pid} 놓임`;
    const h = hp.z - (cast[who].z ?? 0), name = S.CAST[who]?.label ?? who, dm = `${d.toFixed(1)} m`;
    if (d <= 0.6) return `${pid} ${h >= 0.85 ? `${name} 손` : h >= 0.45 ? `${name} 무릎` : '놓임'}`;
    if (d <= 1.0 && h >= 0.85) return `${pid} ⚠손 높이(가장 가까운 사람: ${name}, ${dm}) — 내민 것인지 놓인 것인지 확인`;
    return `${pid} 놓임(가장 가까운 사람: ${name}, ${dm})`;
  }).join(', ') || '—';
  let flags = 0;
  const ambSeen = new Set();
  for (const sh of rows) {
    const [id, , , , , , , state, o, c, state2] = sh;
    const cam = mkCam();
    const cast = cam.castOf(state, o.face, o.at);
    const subj = (Array.isArray(o.s) ? o.s : [o.s, o.pov, o.fc, o.fc2]).filter((x) => typeof x === 'string' && cast[x]);
    const act = c.perf?.act ?? '';
    const desc = [...new Set(subj)].map((sid) => `${S.CAST[sid]?.label ?? sid} ${pose[cast[sid].pose]}${cast[sid].z ? `(단 ${cast[sid].z}m)` : ''}`).join(', ') || '—';
    const propList = Object.entries(S.STATES[state].props ?? {}).filter(([, p]) => p);
    let props = where(cam, propList, cast);
    if (state2) props = `시작: ${props}<br>끝(${state2}): ${where(cam, Object.entries(S.STATES[state2].props ?? {}).filter(([, p]) => p), cam.castOf(state2, o.face, o.at))}`;
    const f2 = [];
    const amb = state.split('@')[0] + (state2 ? '>' + state2 : '');
    if (props.includes('⚠') && !ambSeen.has(amb)) { ambSeen.add(amb); f2.push('⚠ 손 높이 소품의 주인 확인(이 상태를 쓰는 숏 중 처음 한 번만 표시)'); }
    const m = propAct(act);
    if (m) {
      const base = state.split('@')[0], n = users[base].length, w = m[0].trim();
      if (state2) f2.push(`소품 동작("${w}") — 끝 상태 ${state2}로 렌더함: 시작=동작 전, 끝=동작 후인지 확인`);
      else if (!propList.length) f2.push(`⚠ 콘티에 소품 동작("${w}")이 있는데 이 상태에 소품이 없음`);
      else if (n > 1) f2.push(`⚠ 소품 동작("${w}") — 상태 ${base}를 ${n}숏이 같이 씀(${users[base][0]}~${users[base][n - 1]}): 이 숏 앞뒤로 상태를 나누고, 숏 안에서 바뀌면 끝 상태(st2)를 지정`);
      else f2.push(`⚠ 소품 동작("${w}") — 숏 안에서 바뀌면 끝 상태(st2)를 지정`);
    }
    for (const sid of new Set(subj)) {
      const p = cast[sid].pose, name = S.CAST[sid]?.label ?? sid;
      const near = act.includes(name.slice(-2)) || subj.length === 1;
      if (!near) continue;
      if (p === 'stand' && /앉[아은는음]|착석/.test(act)) f2.push(`⚠ 콘티는 앉음, 배치는 ${name} 서기`);
      if (p === 'sit' && /일어[나서]|서서|선 채/.test(act)) f2.push(`⚠ 콘티는 서 있음, 배치는 ${name} 앉기`);
    }
    flags += f2.length;
    lines.push(`| ${id} | ${state}${state2 ? ` → ${state2}` : ''} | ${act.replace(/\|/g, '/')} | ${desc} | ${props} | ${f2.join(' ')} |`);
  }
  // 컷 연결(30도 법칙): 컷 표 순서대로 배치·카메라가 있는 맞닿은 숏끼리
  const camRows = [];
  {
    const cam = mkCam();
    for (const sh of rows) camRows.push(planShot(sh, cam).row);
  }
  const jumps = cutJumps(jumpInputs(camRows));
  lines.push('', '## 컷 연결 (30도 법칙)', ...(jumps.length
    ? jumps.map((j) => `- ⚠ ${j.from} → ${j.to}: 같은 대상인데 각도 ${j.angle}°, 크기 ${j.ratio}배만 달라 컷이 튀어 보일 수 있음`)
    : ['문제 없음']));
  writeFileSync(join(B, 'check.md'), lines.join('\n') + '\n', 'utf8');
  console.log(`대조표: ${join(B, 'check.md')} — ${rows.length}숏, 자동 어긋남 후보 ${flags}건, 컷 연결(30도 법칙) ${jumps.length}건`);
}

// ── plan: 위에서 본 배치도 + 평면도 ────────────────────────
async function plan() {
  const { openBrowser, fileUrl } = await import('../lib/browser.mjs');
  // 위에서 보는 카메라: 기본 장소는 씬 파일 PLAN(없으면 장소 판의 env_plan.json), 다른 장소는 그 장소의 env_plan.json
  const planOf = (loc) => {
    const P = (!loc && S.PLAN) || J(join(envDir(loc), 'env_plan.json'), {});
    return { center: P.center ?? [0, 0], height: P.height ?? 60, fovd: P.fov ?? 46 };
  };
  const PW = 1600, PH = 1200;
  const dir = join(OUT, 'plan'); mkdirSync(dir, { recursive: true });
  const cam = mkCam();
  const rows = existsSync(join(work, 'cuts.json')) ? shotRows() : [];
  const states = Object.keys(S.STATES).filter((k) => !k.includes('@'));
  const tiles = [];
  for (const st of states) {
    const loc = locOf(st);
    const { center, height, fovd } = planOf(loc);
    const tanV = Math.tan((fovd * Math.PI) / 360), tanH = tanV * (PW / PH);
    const proj = ([x, y], z) => { const d = height - z; return [PW / 2 + ((x - center[0]) / (d * tanH)) * (PW / 2), PH / 2 - ((y - center[1]) / (d * tanV)) * (PH / 2)]; };
    const cast = cam.castOf(st);
    const job = { op: 'shot', model: rel(join(envOf(st), 'env.glb')), appearance: 'material', width: PW, height: PH, fps: FPS, floor: false, passes: ['rgb'],
      actors: actorList(cam, st, cast), ...LOOK(st), output: rel(join(dir, `${st}.png`)), frame: 0,
      camera: { pos: toGl([center[0], center[1] - 0.1, height]), target: toGl([center[0], center[1], 0]), fov_deg: fovd } };
    render(job, `plan_${st}`);
    const labels = Object.entries(cast).map(([id, c]) => { const [px, py] = proj(c.pos, c.z); return { name: S.CAST[id]?.label ?? id, px, py, pose: c.pose, color: S.CAST[id]?.color ?? [1, 1, 1] }; });
    const used = rows.filter((r) => r[7] === st || r[7].startsWith(st + '@')).map((r) => r[0]);
    tiles.push({ st, loc, img: join(dir, `${st}.png`), labels, used });
  }
  const ds = J(join(work, 'scene.json'), {}).dataset;
  const A = J(join(work, 'assets.json'), null);
  const floor = A && ds ? A.backgrounds.plan.map((p) => join(ds, p)) : [];
  const blocking = A && ds ? A.backgrounds.blocking.map((p) => join(ds, p)) : [];
  const E = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const rgb = (c) => `rgb(${c.map((v) => Math.round(Math.min(1, v) * 255)).join(',')})`;
  const tw = 800, th = tw * PH / PW, k = tw / PW;
  const refs = [...floor, ...blocking].map((p) => `<div class="t ref"><img src="${fileUrl(p)}"><b>${E(p.split(/[\\/]/).pop())}</b></div>`).join('');
  // 인물 자리에 점, 이름표는 점 옆에 — 겹치면 반대쪽·아래로 비킨다
  const placeLabels = (labels) => {
    const boxes = [], out = [];
    for (const l of [...labels].sort((p, q) => p.py - q.py)) {
      const x = l.px * k, y = l.py * k, text = `${l.name}${l.pose === 'sit' ? '·앉음' : ''}`, w = text.length * 13 + 12, h = 19;
      const tries = [[8, -h / 2], [-8 - w, -h / 2], [8, -h / 2 - h], [-8 - w, -h / 2 - h], [8, h / 2], [-8 - w, h / 2], [8, -h / 2 - 2 * h], [8, h / 2 + h]];
      let pick = tries[0];
      for (const [dx, dy] of tries) {
        const bx = x + dx, by = y + dy;
        if (!boxes.some((b) => bx < b[0] + b[2] && bx + w > b[0] && by < b[1] + b[3] && by + h > b[1])) { pick = [dx, dy]; break; }
      }
      boxes.push([x + pick[0], y + pick[1], w, h]);
      out.push(`<s style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;background:${rgb(l.color)}"></s><i style="left:${(x + pick[0]).toFixed(0)}px;top:${(y + pick[1]).toFixed(0)}px;border-color:${rgb(l.color)}">${E(text)}</i>`);
    }
    return out.join('');
  };
  const cells = tiles.map((t) => `<div class="t"><div class="pv" style="height:${th}px"><img src="${fileUrl(t.img)}">${placeLabels(t.labels)}</div><b>${E(t.st)}${t.loc ? ` · ${E(t.loc)}` : ""} — ${E(t.used.join(' ') || '쓰는 숏 없음')}</b></div>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#222;width:${tw * 2 + 12}px;display:grid;grid-template-columns:repeat(2,${tw}px);gap:4px;padding:4px;font:15px "Malgun Gothic",sans-serif}
.t{position:relative;background:#000}.t img{width:100%;display:block}.ref img{height:${th}px;object-fit:contain}.pv{position:relative;overflow:hidden}
b{display:block;color:#fff;padding:4px 8px;background:#111}i{position:absolute;font-style:normal;background:rgba(0,0,0,.78);color:#fff;padding:0 5px;height:19px;line-height:19px;border-left:4px solid;font-size:13px;white-space:nowrap;box-sizing:border-box}s{position:absolute;width:9px;height:9px;margin:-5px 0 0 -5px;border-radius:50%;border:1.5px solid #fff;box-sizing:border-box}</style>${refs}${cells}`;
  const b = await openBrowser();
  try {
    const page = join(b.tmp, 'plan.html');
    writeFileSync(page, html, 'utf8');
    await b.goto(fileUrl(page), { width: tw * 2 + 12, height: 50 });
    await b.shot(join(OUT, 'plan_check.jpg'), { format: 'jpeg', quality: 85, fullPage: true });
  } finally { await b.close(); }
  console.log(`배치도: ${join(OUT, 'plan_check.jpg')} — 평면도·동선표 ${floor.length + blocking.length}장 + 상태 ${tiles.length}개`);
}

// ── sheets: 파트별 콘택트 시트 ─────────────────────────────
async function sheets() {
  const { openBrowser, fileUrl } = await import('../lib/browser.mjs');
  const cutsDoc = J(join(work, 'cuts.json'), null);
  const camRows = Object.fromEntries(J(join(OUT, 'cameras.json'), []).map((r) => [r.id, r]));
  const STILL = join(OUT, 'stills');
  const E = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const b = await openBrowser();
  const made = [];
  try {
    for (const p of cutsDoc.parts) {
      const tiles = [];
      for (const c of cutsDoc.cuts.filter((x) => x.part === p.range)) for (const tag of ['a', 'b']) {
        const img = join(STILL, `${c.cut}_${tag}.png`);
        if (!existsSync(img)) continue;
        const moving = existsSync(join(STILL, `${c.cut}_b.png`));   // 끝 렌더: 카메라 무빙 또는 숏 안 상태 변화(st2)
        const r = camRows[c.cut];
        tiles.push(`<div class="t"><img src="${fileUrl(img)}"><div class="h"><b>${E(c.cut)}${moving ? (tag === 'a' ? '  ▶ 시작' : r?.state2 ? `  ■ 끝 · 상태 ${r.state2}` : '  ■ 끝') : ''}</b><span>${E(`${c.camera.size} · ${c.camera.mm}mm · ${c.camera.move} · ${c.dof.preset} · ${c.dur}초`)}</span><em>초점: ${E(c.dof.focus)}${r?.cam_a?.focus_m ? ` (${r.cam_a.focus_m}m)` : ''}</em></div></div>`);
      }
      if (!tiles.length) continue;
      const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#202020;width:2532px;display:grid;grid-template-columns:repeat(3,840px);gap:6px;padding:0;font:16px "Malgun Gothic",sans-serif}.t{position:relative}img{width:840px;height:360px;display:block}.h{position:absolute;left:0;top:0;right:0;height:58px;background:rgba(0,0,0,.6);color:#ddd;padding:4px 12px;box-sizing:border-box}b{font-size:22px;color:#fff;display:block}span{font-size:15px}em{position:absolute;right:12px;top:32px;font-style:normal;color:#ffd27a;font-size:15px}</style>${tiles.join('')}`;
      const page = join(b.tmp, 'sheet.html');
      writeFileSync(page, html, 'utf8');
      await b.goto(fileUrl(page), { width: 2532, height: 50 });
      const name = `sheet_CUT${p.range.replace(/[–\-~]/, '-')}.jpg`;
      await b.shot(join(OUT, name), { format: 'jpeg', quality: 85, fullPage: true });
      made.push(`${name}(${tiles.length})`);
    }
  } finally { await b.close(); }
  console.log(`콘택트 시트: ${made.join(', ')}`);
}

// ── cast: 군중 한 명마다 엑스트라 시트 고정 배정 ─────────────
async function cast() {
  const { openBrowser, fileUrl } = await import('../lib/browser.mjs');
  const A = J(join(work, 'assets.json'), null), ds = J(join(work, 'scene.json'), {}).dataset;
  if (!A || !ds) throw new Error('assets.json이나 scene.json의 데이터셋 경로가 없습니다 — 먼저 시작 단계를 하세요');
  const cfg = S.CROWD?.sheets ?? {};
  const kindOf = cfg.kindOf ?? ((id) => (id[0] === 'M' ? 'm' : 'f'));
  // 파일 경로 순(코드 포인트 순)으로 — 배정의 동점 처리 순서가 이것으로 정해진다
  const extras = A.characters.filter((c) => c.role === 'extra' && c.id).sort((p, q) => (p.file < q.file ? -1 : p.file > q.file ? 1 : 0));
  // 의상 밝기: 정면도(왼쪽 1/3)를 40×120으로 줄여 목~발목 구간에서 배경색(모서리)이 아닌 픽셀의 평균 밝기
  const b = await openBrowser();
  let lum;
  try {
    const page = join(b.tmp, 'luma.html');
    writeFileSync(page, '<!doctype html><canvas id=c width=40 height=120></canvas>', 'utf8');
    await b.goto(fileUrl(page), { width: 100, height: 100 });
    lum = await b.eval(`(async () => { const out = []; const x = document.getElementById('c').getContext('2d', { willReadFrequently: true });
      for (const u of ${JSON.stringify(extras.map((e) => fileUrl(join(ds, e.file))))}) {
        const im = new Image(); im.src = u; await im.decode();
        x.clearRect(0, 0, 40, 120); x.drawImage(im, 0, 0, im.width / 3, im.height, 0, 0, 40, 120);
        const d = x.getImageData(0, 0, 40, 120).data, bg = [d[0], d[1], d[2]]; let s = 0, n = 0;
        for (let y = 26; y < 108; y++) for (let i = 0; i < 40; i++) { const o = (y * 40 + i) * 4;
          if (Math.abs(d[o] - bg[0]) + Math.abs(d[o + 1] - bg[1]) + Math.abs(d[o + 2] - bg[2]) < 40) continue;
          s += 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]; n++; }
        out.push(n ? s / n : 128); } return out; })()`);
  } finally { await b.close(); }
  const L = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  // 군중 하나(장소 하나)마다: 그 군중 설정의 톤으로 시트를 나누고, 사람마다 시트를 고정 배정
  const assign = (crowdCfg, people) => {
    const cfg = crowdCfg.sheets ?? {};
    const tones = Object.keys(crowdCfg.tones).sort((p, q) => L(crowdCfg.tones[p]) - L(crowdCfg.tones[q]));
    const sheetsL = extras.map((e, i) => ({ id: e.id, k: kindOf(e.id), luma: Math.round(lum[i]), file: e.file }));
    // 성별마다 밝기 순으로 톤을 나눈다(톤 2개면 중앙값 기준). 경계에 걸린 시트는 씬 CROWD.sheets.tone으로 고정할 수 있다
    for (const k of new Set(sheetsL.map((s) => s.k))) {
      const g = sheetsL.filter((s) => s.k === k).sort((p, q) => p.luma - q.luma);
      if (tones.length === 2) { const cut = g[Math.floor(g.length * 0.5)].luma; for (const s of g) s.tone = s.luma < cut ? tones[0] : tones[1]; }
      else g.forEach((s, i) => { s.tone = tones[Math.min(tones.length - 1, Math.floor((i / g.length) * tones.length))]; });
    }
    for (const s of sheetsL) if (cfg.tone?.[s.id]) { s.tone = cfg.tone[s.id]; s.pinned = true; }
    const reserved = cfg.reserved ?? [], roleSheets = cfg.roles ?? {};
    const uses = Object.fromEntries(sheetsL.map((s) => [s.id, []]));
    const roleN = {};
    const out = [];
    for (const c of people) {
      if (roleSheets[c.role]) { const R = roleSheets[c.role]; out.push({ ...c, sheet: R[(roleN[c.role] = (roleN[c.role] ?? -1) + 1) % R.length] }); continue; }
      const pool = sheetsL.filter((s) => s.k === c.k && s.tone === c.tone && !reserved.includes(s.id));
      if (!pool.length) { warn.push(`군중 ${c.i}: 맞는 시트 없음(${c.k}/${c.tone})`); out.push({ ...c, sheet: null }); continue; }
      const minUse = Math.min(...pool.map((s) => uses[s.id].length));
      let best = null, bestD = -1;
      for (const s of pool.filter((p) => uses[p.id].length === minUse)) {
        const d = uses[s.id].length ? Math.min(...uses[s.id].map(([x, y]) => Math.hypot(x - c.x, y - c.y))) : 1e9;
        if (d > bestD) { bestD = d; best = s; }
      }
      uses[best.id].push([c.x, c.y]);
      out.push({ ...c, sheet: best.id });
    }
    return { sheetsL, out, uses };
  };
  // 기본 장소 군중은 예전 모양 그대로 { sheets, crowd }. 다른 장소 군중은 crowd에 loc를 붙여 뒤에 잇고, 그 장소의 톤 나눔은 sheetsByLoc에
  let main = null;
  const crowdAll = [], sheetsByLoc = {}, gaps = [];
  for (const [loc, crowdCfg] of crowdConfigs()) {
    const people = J(crowdJson(loc), null);
    if (!people) throw new Error(`${rel(crowdJson(loc))}이 없습니다 — 먼저 assets 단계를 하세요`);
    const r = assign(crowdCfg, people);
    if (!loc) main = r; else sheetsByLoc[loc] = r.sheetsL;
    crowdAll.push(...(loc ? r.out.map((c) => ({ ...c, loc })) : r.out));
    gaps.push(...Object.values(r.uses).filter((u) => u.length > 1).map((u) => Math.min(...u.flatMap((a, i) => u.slice(i + 1).map((q) => Math.hypot(a[0] - q[0], a[1] - q[1]))))));
  }
  const doc = { sheets: main?.sheetsL ?? [], crowd: crowdAll, ...(Object.keys(sheetsByLoc).length ? { sheetsByLoc } : {}) };
  writeFileSync(join(B, 'crowd_cast.json'), JSON.stringify(doc, null, 0).replace(/},{/g, '},\n{'), 'utf8');
  console.log(`엑스트라 배정: 군중 ${crowdAll.length}명, 시트 ${extras.length}장, 같은 시트 최소 간격 ${gaps.length ? Math.min(...gaps).toFixed(1) : '-'}m`);
}

// ── poses: 관절 마네킹 설명서 ─────────────────────────────
async function poses() {
  const L = ['# 관절 마네킹 설명서 (blockout.mjs poses)', '', '인물 기준: x = 자기 오른쪽, y = 앞, z = 위(m). 왼쪽 관절은 _l, 오른쪽은 _r. 범위를 넘는 값은 잘리고 경고가 난다.', '', '## 관절 (각도는 도)'];
  for (const [jn, parts] of Object.entries(JOINTS)) L.push(`- ${jn}${['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].includes(jn) ? '_l / _r' : ''}: ${Object.entries(parts).map(([k, [lo, hi, say]]) => `${k} ${lo}~${hi} (${say})`).join(' · ')}`);
  L.push(`- hand_l / hand_r: 손 모양 ${Object.entries(HANDS).map(([k, h]) => `${k}(${h.say})`).join(' | ')}. 세밀하게: {is:'relax', curl:0~100, thumb:0~100}(네 손가락은 함께 굽는다)`, '- reach의 hand_l/r에 더할 수 있는 것: palm(손바닥이 보는 쪽)·fingers(손끝이 가리키는 쪽)·elbow(팔꿈치가 나가는 쪽) = up·down(세상) in·out·front·back·head·feet(내 몸) | [x,y,z](인물 기준) | {world:[x,y,z]}(평면 방향)', '', '## 자세 모음 (act: \'이름\')');
  for (const [k, p] of Object.entries(PRESETS)) L.push(`- ${k} [${p.base === 'sit' ? '앉기' : p.base === 'lie' ? '눕기' : '서기'}] ${p.say}${p.reach ? ' — 손·발 목표: ' + Object.keys(p.reach).join(', ') : ''}`);
  L.push('', '## 몸 기준점 (손·발 목표에 이름으로)', LANDMARKS.join(', '));
  console.log(L.join('\n'));
  if (!opt('--sheet')) return;
  // 씬 인물마다 자세 모음을 정면·옆으로 렌더
  const dir = join(OUT, 'poses'); mkdirSync(dir, { recursive: true });
  const names = Object.keys(PRESETS).filter((k) => !PRESETS[k].reach || !Object.keys(PRESETS[k].reach).some((r) => r.startsWith('foot')));
  for (const [id, c] of Object.entries(S.CAST)) {
    const lines = ['units("m")'];
    names.forEach((n, i) => {
      const s2 = solve(c, resolveAct(c, { act: n }), { who: id, seatH: SEAT_H });
      for (const [k, spin, dx] of [['f', 180, 0], ['s', 90, 0.9]]) {
        const xf = ` | rot(0, 0, ${spin}) | move(${(i % 7) * 2.2 + dx}, 0, ${Math.floor(i / 7) * -2.3}) | mat(`;
        lines.push(...figureForma(`${id}_${n}_${k}`, s2, c.color).split('\n').map((ln) => ln.replace(/ \| mat\(/, xf)));
        if (s2.base === 'sit') lines.push(`seat_${n}_${k} = box(0.4, 0.4, ${SEAT_H}) | align_z0(0) | move(0, -0.1, 0)${xf}"seat", color=(0.3,0.3,0.3))`);
      }
    });
    const src = join(dir, `poses_${id}.forma`), glb = join(dir, `poses_${id}.glb`), png = join(OUT, `poses_${id}.png`);
    writeFileSync(src, lines.join('\n') + '\n');
    execFileSync(T.forma, ['eval', '--scene', '--out', glb, src], { encoding: 'utf8', maxBuffer: 64 << 20 });
    const rows = Math.ceil(names.length / 7);
    render({ op: 'shot', model: rel(glb), appearance: 'material', width: 2100, height: 300 * rows + 60, fps: FPS, floor: false, passes: ['rgb'], frame: 0, lighting: 'studio',
      camera: { pos: [6.95, -((rows - 1) * 2.3) / 2 + 0.9, 30], target: [6.95, -((rows - 1) * 2.3) / 2 + 0.9, 0], projection: 'ortho', ortho_scale: 2.3 * rows + 0.3 }, output: rel(png) }, `poses_${id}`);
    console.log(`${png} — ${names.map((n, i) => `${i + 1}:${n}`).join(' ')}`);
  }
}

const STEPS = { tools: async () => console.log(`FormFrame 준비됨: ${T.formframe}`), assets, check, plan, shots, cams, sheets, cast, poses };
const order = step === 'all' ? ['assets', 'check', 'plan', 'shots', 'sheets', 'cast'] : [step];
for (const s of order) {
  if (!STEPS[s]) { console.error(`모르는 단계: ${s}`); process.exit(2); }
  const t0 = Date.now();
  await STEPS[s]();
  console.log(`[${s}] ${((Date.now() - t0) / 1000).toFixed(1)}초`);
}
console.log(warn.length ? `확인 필요 ${warn.length}건:\n  - ${[...new Set(warn)].join('\n  - ')}` : '확인 필요: 없음');
