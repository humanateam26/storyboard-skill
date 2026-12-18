// 관절 마네킹(데생 인형): 체형(CAST) + 자세(act)로 마디마다 따로 놓인 인물 모델을 forma 스크립트로 만든다.
// 설명서: references/figure.md (관절 이름·부호·범위, 자세 모음, 목표점 쓰는 법).
//
// 좌표: 인물 기준 x=자기 오른쪽, y=앞, z=위(m). 원점 = 발 사이 바닥(앉으면 엉덩이 아래 바닥).
// 서기 자세는 가장 낮은 발바닥(무릎 꿇으면 무릎)이 z=0에 닿게 내리고, 앉기 자세는 엉덩이 밑면이 seat 높이에 놓인다.
import { createHash } from 'node:crypto';
import { f, MAT } from './forma.mjs';

// ── 벡터·회전 ──────────────────────────────────────────────
const D = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const scl = (a, k) => a.map((x) => x * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
const nrm = (a) => { const l = len(a); return l < 1e-9 ? [0, 0, 1] : scl(a, 1 / l); };
const Rx = (t) => { const c = Math.cos(t * D), s = Math.sin(t * D); return [[1, 0, 0], [0, c, -s], [0, s, c]]; };
const Ry = (t) => { const c = Math.cos(t * D), s = Math.sin(t * D); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; };
const Rz = (t) => { const c = Math.cos(t * D), s = Math.sin(t * D); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
const mm = (...Ms) => Ms.reduce((A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j])));
const mv = (A, v) => A.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const cols = (x, y, z) => [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]];
const col = (R, j) => [R[0][j], R[1][j], R[2][j]];
// forma rot(a,b,c) = Rz(c)·Ry(b)·Rx(a)
function euler(R) {
  const sb = clamp(-R[2][0], -1, 1), b = Math.asin(sb);
  if (Math.abs(Math.cos(b)) < 1e-6) return [Math.atan2(-R[1][2], R[1][1]) / D, b / D, 0];
  return [Math.atan2(R[2][1], R[2][2]) / D, b / D, Math.atan2(R[1][0], R[0][0]) / D];
}
/** z축을 dir로 보내는 회전(굴림은 아무렇게나, 늘 같게) */
function alongZ(dir) {
  const z = nrm(dir);
  const helper = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = nrm(cross(helper, z));
  return cols(x, cross(z, x), z);
}

// ── 관절 표: [최소, 최대, 뜻]. 이것이 Claude가 보는 설명서의 원본이다 (references/figure.md와 같게) ──
export const JOINTS = {
  waist: { bend: [-30, 100, '허리 앞으로 숙임 +, 뒤로 젖힘 -'], side: [-35, 35, '자기 오른쪽으로 기울임 +'], turn: [-45, 45, '자기 오른쪽으로 돌림 +'] },
  chest: { bend: [-20, 40, '가슴 앞으로 웅크림 +, 가슴 폄 -'], side: [-25, 25, '자기 오른쪽으로 기울임 +'], turn: [-35, 35, '자기 오른쪽으로 돌림 +'] },
  neck: { nod: [-50, 65, '고개 숙임 +, 고개 듦 -'], tilt: [-35, 35, '오른쪽 귀를 오른 어깨 쪽으로 +'], turn: [-80, 80, '고개를 자기 오른쪽으로 +'] },
  shoulder: { fwd: [-60, 180, '팔을 앞으로 들기 +(90 = 앞으로 수평, 180 = 머리 위), 뒤로 -'], side: [-10, 180, '팔을 옆으로 벌리기 +(90 = 옆으로 수평)'], twist: [-90, 90, '위팔을 안쪽으로 비틀기 +'] },
  elbow: { bend: [0, 150, '팔꿈치 굽힘(0 = 쭉 폄)'] },
  wrist: { bend: [-70, 80, '손바닥 쪽으로 꺾기 +'], twist: [-90, 100, '손바닥 엎기 +(팔을 앞으로 들면 손바닥이 아래로), 뒤집기 -'] },
  hip: { fwd: [-30, 130, '다리를 앞으로 들기 +(90 = 앉은 허벅지), 뒤로 -'], side: [-20, 70, '다리를 옆으로 벌리기 +'], twist: [-40, 40, '발끝을 바깥으로 +'] },
  knee: { bend: [0, 150, '무릎 굽힘(90 = 앉은 무릎)'] },
  ankle: { point: [-30, 50, '발끝 내리기 +(까치발), 발끝 올리기 -'] },
};
export const SIDED = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];
/**
 * 손 모양. 네 손가락은 한 덩어리로 굽힌다: curl 0(폄)~100(주먹). thumb 0(벌림)~100(맞닿음). index = 검지만 따로(point)
 * prox·dist: curl 대신 두 마디 각도를 직접. touch: 목표에 닿는 자리
 */
export const HANDS = {
  open: { say: '쫙 폄(손 얹기, 내밀기)', curl: 0, thumb: 15, touch: 'palm' },
  relax: { say: '살짝 굽힘(기본)', curl: 24, thumb: 35, touch: 'palm' },
  grip: { say: '막대·손을 감싸 쥠. 목표 = 쥔 것의 가운데', curl: 64, thumb: 85, touch: 'grip' },
  pinch: { say: '네 손가락과 엄지로 얇은 것을 집음(액자·편지). 목표 = 집은 자리', prox: 72, dist: 55, thumb: 100, touch: 'pinch' },
  fist: { say: '주먹', curl: 100, thumb: 100, touch: 'fist' },
  point: { say: '검지만 폄. 목표 = 검지 끝', curl: 96, thumb: 90, index: 4, touch: 'index' },
};
/** 내 몸의 기준점(손·발 목표에 문자열로 쓴다) */
export const LANDMARKS = ['head', 'mouth', 'ear_l', 'ear_r', 'chest', 'belly', 'shoulder_l', 'shoulder_r', 'hip_l', 'hip_r', 'thigh_l', 'thigh_r', 'knee_l', 'knee_r', 'hand_l', 'hand_r'];

// ── 자세 모음 ─────────────────────────────────────────────
// base: 'stand' | 'sit'.  j: 관절 각도.  reach: 손·발 목표(내 몸 기준점 이름, 인물 기준 [x,y,z], 또는 blockout이 푸는 대상).  hands: 손 모양
export const PRESETS = {
  stand: { base: 'stand', say: '편히 섬' },
  sit: { base: 'sit', say: '앉음, 두 손은 허벅지 위' },
  attention: { base: 'stand', say: '차렷', j: { shoulder_l: { side: 2 }, shoulder_r: { side: 2 }, elbow_l: { bend: 3 }, elbow_r: { bend: 3 } } },
  bow: { base: 'stand', say: '고개 숙여 인사(가볍게, 약 30°)', j: { waist: { bend: 30 }, neck: { nod: 15 }, shoulder_l: { fwd: 10 }, shoulder_r: { fwd: 10 } } },
  bow_deep: { base: 'stand', say: '깊이 숙여 인사(약 60°)', j: { waist: { bend: 60 }, neck: { nod: 15 }, shoulder_l: { fwd: 15 }, shoulder_r: { fwd: 15 } } },
  walk: { base: 'stand', say: '걷는 중(왼발 앞)', j: { hip_l: { fwd: 22 }, knee_l: { bend: 8 }, hip_r: { fwd: -14 }, knee_r: { bend: 12 }, ankle_r: { point: -20 }, shoulder_l: { fwd: -15 }, shoulder_r: { fwd: 18 }, elbow_l: { bend: 15 }, elbow_r: { bend: 20 } } },
  run: { base: 'stand', say: '달리는 중(왼발 앞)', j: { waist: { bend: 14 }, hip_l: { fwd: 55 }, knee_l: { bend: 75 }, hip_r: { fwd: -22 }, knee_r: { bend: 55 }, ankle_r: { point: 25 }, shoulder_l: { fwd: -40 }, shoulder_r: { fwd: 45 }, elbow_l: { bend: 95 }, elbow_r: { bend: 90 }, hand_l: 'fist', hand_r: 'fist' } },
  step: { base: 'stand', say: '한 걸음 내디딤(오른발 앞)', j: { hip_r: { fwd: 25 }, knee_r: { bend: 8 }, hip_l: { fwd: -10 }, knee_l: { bend: 6 }, ankle_l: { point: -16 }, waist: { bend: 5 } } },
  reach: { base: 'stand', say: '오른손을 앞으로 뻗음', j: { shoulder_r: { fwd: 80 }, elbow_r: { bend: 12 }, wrist_r: { twist: 70 }, waist: { bend: 6 } } },
  point: { base: 'stand', say: '오른손으로 가리킴', j: { shoulder_r: { fwd: 85 }, elbow_r: { bend: 5 }, wrist_r: { twist: 80 }, hand_r: 'point' } },
  wave: { base: 'stand', say: '오른손 흔들기(손을 얼굴 옆으로 듦)', j: { shoulder_r: { side: 70, fwd: 15, twist: -80 }, elbow_r: { bend: 100 }, wrist_r: { twist: -20 } } },
  arms_out: { base: 'stand', say: '두 팔을 앞으로 내밂(빈손)', j: { shoulder_l: { fwd: 45 }, shoulder_r: { fwd: 45 }, elbow_l: { bend: 35 }, elbow_r: { bend: 35 }, wrist_l: { twist: 70 }, wrist_r: { twist: 70 } } },
  arms_crossed: { base: 'stand', say: '팔짱', j: { shoulder_l: { fwd: 30, twist: 55 }, shoulder_r: { fwd: 35, twist: 55 }, elbow_l: { bend: 115 }, elbow_r: { bend: 105 }, hand_l: 'fist', hand_r: 'fist' } },
  hands_on_hips: { base: 'stand', say: '두 손을 허리에', j: { shoulder_l: { side: 40, fwd: -10 }, shoulder_r: { side: 40, fwd: -10 } }, reach: { hand_l: { at: 'hip_l', off: [-0.03, 0.02, 0.1] }, hand_r: { at: 'hip_r', off: [0.03, 0.02, 0.1] } } },
  hands_on_knees: { base: 'stand', say: '무릎 짚고 숙임(숨 고르기)', j: { waist: { bend: 62 }, chest: { bend: 12 }, neck: { nod: -40 }, hip_l: { fwd: 14 }, hip_r: { fwd: 14 }, knee_l: { bend: 34 }, knee_r: { bend: 34 }, ankle_l: { point: -20 }, ankle_r: { point: -20 } }, reach: { hand_l: { at: 'knee_l', off: [0, 0.02, 0.05] }, hand_r: { at: 'knee_r', off: [0, 0.02, 0.05] } } },
  phone: { base: 'stand', say: '오른손 전화(귀에 댐)', j: { hand_r: 'grip' }, reach: { hand_r: { at: 'ear_r', off: [0.05, 0.06, -0.04], palm: 'in', elbow: 'down' } } },
  crouch: { base: 'stand', say: '쪼그려 앉음', j: { hip_l: { fwd: 115, side: 15 }, hip_r: { fwd: 115, side: 15 }, knee_l: { bend: 140 }, knee_r: { bend: 140 }, ankle_l: { point: -20 }, ankle_r: { point: -20 }, waist: { bend: 25 } }, reach: { hand_l: { at: 'knee_l', off: [0, 0.05, 0.03] }, hand_r: { at: 'knee_r', off: [0, 0.05, 0.03] } } },
  kneel: { base: 'stand', say: '한쪽 무릎 꿇음(왼 무릎이 바닥)', j: { hip_r: { fwd: 85 }, knee_r: { bend: 90 }, hip_l: { fwd: -5 }, knee_l: { bend: 95 }, ankle_l: { point: 40 } }, reach: { hand_r: { at: 'knee_r', off: [0, 0, 0.05] } } },
  sit_lean: { base: 'sit', say: '앉아서 앞으로 기울임(팔꿈치를 무릎에)', j: { waist: { bend: 28 }, neck: { nod: -15 } }, reach: { hand_l: { at: 'knee_l', off: [0.02, 0.1, 0.06] }, hand_r: { at: 'knee_r', off: [-0.02, 0.1, 0.06] } } },
  sit_back: { base: 'sit', say: '등을 기대고 앉음', j: { waist: { bend: -15 }, neck: { nod: 10 } } },
  lie: { base: 'lie', say: '반듯이 누움(등이 아래, 머리가 a 방향). 침대면 z = 매트리스 윗면, 베개는 neck nod로', tilt: { pitch: -90, roll: 180 }, j: { neck: { nod: 12 }, knee_l: { bend: 6 }, knee_r: { bend: 6 } } },
  lie_side: { base: 'lie', say: '왼쪽으로 모로 누움(얼굴은 몸의 오른쪽 = 위에서 보면 a의 오른쪽), 무릎을 조금 굽힘', tilt: { pitch: -90, roll: -90 }, j: { hip_l: { fwd: 35 }, hip_r: { fwd: 40 }, knee_l: { bend: 50 }, knee_r: { bend: 55 }, shoulder_l: { fwd: 70 }, shoulder_r: { fwd: 40 }, elbow_l: { bend: 70 }, elbow_r: { bend: 40 }, neck: { nod: 15 } } },
  prone: { base: 'lie', say: '엎드려 누움(얼굴을 오른쪽으로 돌림)', tilt: { pitch: -90, roll: 0 }, j: { neck: { turn: 75, nod: -10 }, shoulder_l: { side: 10 }, shoulder_r: { side: 10 } } },
  sit_slump: { base: 'sit', say: '앉은 채 앞으로 엎드림(팔을 포개고 얼굴을 묻음). 팔을 침대·탁자에 놓으려면 reach로 그 면 위 좌표를', j: { waist: { bend: 62 }, chest: { bend: 18 }, neck: { nod: 35 }, hand_l: 'open', hand_r: 'open' }, reach: { hand_l: { at: 'mouth', off: [0.16, 0.04, -0.12] }, hand_r: { at: 'mouth', off: [-0.16, 0.02, -0.15] } } },
  ride: { base: 'sit', say: '자전거 타기(손·발 목표는 씬에서: reach hand_l/hand_r/foot_l/foot_r)', j: { waist: { bend: 18 }, neck: { nod: -12 }, hip_l: { fwd: 60 }, hip_r: { fwd: 60 }, knee_l: { bend: 70 }, knee_r: { bend: 70 }, wrist_l: { twist: 85 }, wrist_r: { twist: 85 }, hand_l: 'grip', hand_r: 'grip' }, floor: false },
};
const BASE = {
  stand: { j: { shoulder_l: { side: 6 }, shoulder_r: { side: 6 }, elbow_l: { bend: 10 }, elbow_r: { bend: 10 } } },
  lie: { j: { shoulder_l: { side: 8 }, shoulder_r: { side: 8 }, elbow_l: { bend: 10 }, elbow_r: { bend: 10 } } },
  sit: { j: { hip_l: { fwd: 90, side: 4 }, hip_r: { fwd: 90, side: 4 }, knee_l: { bend: 90 }, knee_r: { bend: 90 }, wrist_l: { twist: 75 }, wrist_r: { twist: 75 } }, reach: { hand_l: { at: 'thigh_l', off: [0, 0.04, 0.01], palm: 'down' }, hand_r: { at: 'thigh_r', off: [0, 0.04, 0.01], palm: 'down' } } },
};

// ── 체형 ──────────────────────────────────────────────────
// 나이 → [머리 수(등신), 엉덩이 관절 높이/키]
const AGES = [[2, 4.6, 0.38], [4, 5.2, 0.41], [7, 6.0, 0.45], [10, 6.5, 0.47], [13, 7.0, 0.49], [17, 7.5, 0.5]];
function ageRow(age) {
  if (age <= AGES[0][0]) return AGES[0].slice(1);
  for (let i = 1; i < AGES.length; i++) if (age <= AGES[i][0]) {
    const [a0, h0, l0] = AGES[i - 1], [a1, h1, l1] = AGES[i], t = (age - a0) / (a1 - a0);
    return [h0 + (h1 - h0) * t, l0 + (l1 - l0) * t];
  }
  return AGES[AGES.length - 1].slice(1);
}
/** 체형 값: CAST의 {kind, H, build, age?, body?} → 마디 길이·굵기(m) */
export function proportions(c) {
  const H = c.H, b = c.build ?? 1, F = c.kind === 'F', o = c.body ?? {};
  const age = c.age ?? 30, child = age < 13;
  const [heads0, legs0] = ageRow(age);
  const heads = o.heads ?? heads0, legFrac = o.legs ?? legs0;
  const headH = H / heads, headR = headH / 2.24;
  const ankleH = 0.045 * H, hipZ = legFrac * H, hipDrop = 0.015 * H, legLen = hipZ - hipDrop - ankleH;   // 엉덩이 관절은 골반 기준점보다 hipDrop 아래
  const neckL = (child ? 0.03 : 0.036) * H;
  const neckTop = H - headH / 2 - headR * 0.95;
  const N = neckTop - neckL;
  const torso = N - hipZ;
  const sh = o.shoulders ?? 1, hp = o.hips ?? 1, ch = o.chest ?? 1, arm = o.arms ?? 1;
  return {
    H, b, F, age, headH, headR, ankleH, hipZ, neckL, neckTop,
    thigh: legLen * 0.53, shin: legLen * 0.47, Lp: torso * 0.38, Lc: torso * 0.62,
    upper: 0.186 * H * arm, fore: 0.146 * H * arm, handL: 0.1 * H, handW: 0.046 * H, handT: 0.017 * H,
    hipDrop, footL: 0.15 * H, footW: 0.052 * H,
    shW: (child ? 0.2 : F ? 0.185 : 0.205) * H * b * sh,
    hipW: (F ? 0.105 : 0.095) * H * b * hp,
    pelvisW: (F ? 0.2 : 0.185) * H * b * hp,
    tD: (F ? 0.115 : 0.125) * H * Math.sqrt(b) * ch,
    belly: o.belly ?? 0,
    r: { ua: [0.027 * H * b, 0.021 * H * b], fa: [0.021 * H * b, 0.016 * H * b], th: [0.048 * H * b, 0.033 * H * b], sh: [0.032 * H * b, 0.021 * H * b], neck: 0.024 * H * Math.sqrt(b) },
    ball: { shoulder: 0.03 * H * b, elbow: 0.022 * H * b, wrist: 0.015 * H * b, knee: 0.034 * H * b, ankle: 0.022 * H * b },
  };
}

// ── 자세 정리: act(문자열 또는 {is, j, reach, look, seat, floor}) → 각도·목표 ─────
function merge(dst, src, delta = false) {
  for (const [k, v] of Object.entries(src ?? {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) { dst[k] = typeof dst[k] === 'object' && dst[k] ? { ...dst[k] } : {}; for (const [p, x] of Object.entries(v)) dst[k][p] = delta ? (dst[k][p] ?? 0) + x : x; }
    else dst[k] = v;
  }
  return dst;
}
/** 자세 하나를 정리한다. c = CAST 항목, entry = 상태의 인물 항목({pose, act}) */
export function resolveAct(c, entry) {
  const warn = [];
  let act = entry.act ?? null;
  if (typeof act === 'string') act = { is: act };
  act = act ?? {};
  const P = act.is ? PRESETS[act.is] : null;
  if (act.is && !P) warn.push(`자세 "${act.is}"가 자세 모음에 없음 — 기본 자세로 그림`);
  const base = P?.base ?? entry.pose ?? 'stand';
  if (P && entry.pose && P.base !== entry.pose && P.base !== 'lie') warn.push(`자세 "${act.is}"는 ${P.base === 'sit' ? '앉은' : '선'} 자세인데 pose가 ${entry.pose} — 자세 쪽을 따름`);
  const j = merge(merge({}, BASE[base].j), P?.j);
  merge(j, c.habit, true);          // 인물 습관(굽은 등 등)은 모든 자세에 더한다
  merge(j, act.j);
  const reach = { ...(BASE[base].reach ?? {}), ...(P?.reach ?? {}), ...(act.reach ?? {}) };
  for (const k of Object.keys(reach)) if (reach[k] === null) delete reach[k];
  // 손 목표가 있는 팔은 각도 대신 목표로 푼다(각도를 직접 준 팔은 기본 목표를 지움)
  for (const s of ['l', 'r']) if (act.j?.[`shoulder_${s}`] || act.j?.[`elbow_${s}`]) if (!act.reach?.[`hand_${s}`]) delete reach[`hand_${s}`];
  // 누운 자세: 온몸 기울기(선 자세를 x축으로 pitch, 머리 축으로 roll). act.tilt로 덮어씀(예 roll -135 = 반쯤 모로)
  const tilt = base === 'lie' ? { pitch: -90, roll: 180, ...(P?.tilt ?? {}), ...(act.tilt ?? {}) } : null;
  return { base, j, reach, tilt, look: act.look ?? null, seat: act.seat ?? null, floor: act.floor ?? P?.floor ?? true, name: act.is ?? base, warn };
}

// ── 풀기 ──────────────────────────────────────────────────
function angle(j, joint, part, sideKey, warn, who) {
  const key = sideKey ? `${joint}_${sideKey}` : joint;
  const v = j[key]?.[part] ?? 0;
  const [lo, hi] = JOINTS[joint][part];
  if (v < lo - 0.01 || v > hi + 0.01) warn.push(`${who} ${key}.${part} ${v}° → ${clamp(v, lo, hi)}° (사람이 움직일 수 있는 범위 ${lo}~${hi}°)`);
  return clamp(v, lo, hi);
}
/** 두 마디 역운동학: 뿌리 P, 목표 T, 길이 a·b, 가운데 관절이 향할 쪽 pole → {M, E, gap} */
function ik2(P, T, a, b, pole) {
  const d0 = len(sub(T, P));
  const d = clamp(d0, Math.abs(a - b) + 1e-4, a + b - 1e-4);
  const u = d0 < 1e-6 ? [0, 0, -1] : nrm(sub(T, P));
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  let pp = sub(pole, scl(u, dot(pole, u)));
  if (len(pp) < 1e-6) pp = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  pp = nrm(pp);
  const M = add(P, add(scl(u, x), scl(pp, h)));
  return { M, E: add(P, scl(u, d)), gap: d0 - (a + b) };
}
/** 마디 방향(뼈는 쉴 때 -z) + 굽힘 축 x로 틀을 만든다 */
const boneFrame = (dir, x) => { const z = scl(nrm(dir), -1); const xx = nrm(sub(x, scl(z, dot(x, z)))); return cols(xx, cross(z, xx), z); };

/** 손 모양 값(이름 | {is, curl, thumb, index}) → 정리된 값. 모르는 이름이면 null */
function handShape(v) {
  const o = typeof v === 'string' ? { is: v } : v ?? {};
  const H = HANDS[o.is ?? 'relax'];
  if (!H) return null;
  const k = (x) => clamp(x, 0, 100);
  const own = o.curl !== undefined;
  const c = k(o.curl ?? H.curl ?? 0);
  return { prox: own || H.prox === undefined ? c * 0.85 : H.prox, dist: own || H.dist === undefined ? c : H.dist, thumb: k(o.thumb ?? H.thumb), index: o.index ?? H.index ?? null, touch: H.touch };
}
/**
 * 손의 뼈대(손 틀: -z 손끝, 손바닥은 안쪽 = -m x, 엄지는 +y). 네 손가락은 같은 각도로 굽는다.
 * 돌려줌: fingers [[밑, 가운데 마디, 끝, 굵기]...], thumb [밑, 마디, 끝], touch(목표에 닿는 점)
 */
function handBones(p, h, m) {
  const hl = p.handL, w = p.handW, t = p.handT;
  const row = [[0.36, 0.46], [0.12, 0.5], [-0.12, 0.47], [-0.36, 0.38]];   // 검지·중지·약지·새끼: [폭 위치, 길이]
  const dir = (deg) => [-m * Math.sin(deg * D), 0, -Math.cos(deg * D)];
  const fingers = row.map(([y, l], i) => {
    const solo = i === 0 && h.index !== null;
    const a = solo ? h.index * 0.85 : h.prox, b = solo ? h.index : h.dist;
    const K = [0, y * w, -0.5 * hl], M = add(K, scl(dir(a), l * 0.55 * hl)), E = add(M, scl(dir(a + b), l * 0.45 * hl));
    return [K, M, E, w * (i === 3 ? 0.118 : 0.135)];
  });
  const B = [-m * t * 0.3, w * 0.4, -0.13 * hl];
  const far = add(B, scl(nrm([-m * 0.2, 0.62, -0.75]), 0.46 * hl));
  const tips = scl(add(fingers[0][2], fingers[1][2]), 0.5);
  const near = h.touch === 'pinch' ? add(tips, [0, 0, 0.07 * hl]) : h.touch === 'palm' ? [-m * 0.12 * hl, w * 0.45, -0.55 * hl] : [-m * 0.32 * hl, w * 0.15, -0.42 * hl];
  const k = h.thumb / 100, th = ik2(B, add(scl(far, 1 - k), scl(near, k)), 0.26 * hl, 0.22 * hl, [m * 0.3, 1, 0]);
  const touch = h.touch === 'pinch' ? scl(add(tips, th.E), 0.5) : h.touch === 'index' ? fingers[0][2]
    : h.touch === 'grip' ? [-m * 0.18 * hl, 0, -0.48 * hl] : h.touch === 'fist' ? [-m * t, 0, -0.42 * hl] : [-m * t * 0.5, 0, -0.45 * hl];
  return { fingers, thumb: [B, th.M, th.E, w * 0.165], touch };
}

/**
 * 자세를 푼다. targets: { hand_l: [x,y,z] | 'knee_l' | {at, off} , ... } (인물 기준 좌표로 이미 바뀐 것), look: [x,y,z](인물 기준) | null
 * seatH: 앉는 면 높이(인물 원점 기준). 돌려줌: 관절 위치·틀, 눈, 경고
 */
export function solve(c, A, { who = '', seatH = 0.42, targets: tIn = {}, look = null } = {}) {
  const p = proportions(c);
  const targets = { ...A.reach, ...tIn };
  const warn = [...A.warn];
  const j = A.j;
  const g = (joint, part, s) => angle(j, joint, part, s, warn, who);
  // 몸통
  let neckTurn = g('neck', 'turn'), neckNod = g('neck', 'nod'), neckTilt = g('neck', 'tilt'), chestTurn = g('chest', 'turn');
  const tR = (bend, side, turn) => mm(Rz(-turn), Rx(-bend), Ry(side));
  const Rw = tR(g('waist', 'bend'), g('waist', 'side'), g('waist', 'turn'));
  const root0 = [0, 0, p.hipZ];
  const L = add(root0, mv(Rw, [0, 0, p.Lp]));
  const chestR = () => mm(Rw, tR(g('chest', 'bend'), g('chest', 'side'), chestTurn));
  let Rc = chestR();
  const N = () => add(L, mv(Rc, [0, 0, p.Lc]));
  // 누운 자세: 선 자세로 풀고 마지막에 온몸을 Q로 기울여 눕힌다. 뿌리(골반)가 인물 원점 위, 몸의 가장 낮은 곳이 누운 면(seat, 기본 0 = 인물 원점 높이)
  const Q = A.tilt ? mm(Ry(A.tilt.roll ?? 0), Rx(A.tilt.pitch ?? -90)) : null;
  let hz = 0;
  const T3 = (M) => [0, 1, 2].map((i) => [0, 1, 2].map((k) => M[k][i]));
  const toBody = (q) => add(mv(T3(Q), sub(q, [0, 0, hz])), root0);   // 인물 기준 좌표 → 선 자세 몸 좌표
  const toWorld = (q) => add(mv(Q, sub(q, root0)), [0, 0, hz]);
  if (Q) {
    const ellLow = (C, R, s) => { const M = mm(Q, R); return toWorld(C)[2] - Math.hypot(M[2][0] * s[0], M[2][1] * s[1], M[2][2] * s[2]); };
    const sphLow = (C, r) => toWorld(C)[2] - r;
    const lows = [
      ellLow(add(root0, mv(Rw, [0, 0, 0.012 * p.H])), Rw, [p.pelvisW / 2, p.tD * 0.47, 0.072 * p.H]),
      ellLow(add(L, mv(Rc, [0, 0, p.Lc * 0.52])), Rc, [p.shW * 0.44, p.tD * 0.5, p.Lc * 0.52]),
      sphLow(add(N(), mv(Rc, [0, 0, p.neckL + p.headR * 0.95])), p.headR * 1.05),
    ];
    for (const s of ['l', 'r']) {
      const m = s === 'r' ? 1 : -1;
      const Hj = add(root0, [m * p.hipW / 2, 0, -p.hipDrop]);
      const Rt = mm(Ry(-m * g('hip', 'side', s)), Rx(g('hip', 'fwd', s)), Rz(-m * g('hip', 'twist', s)));
      const K = add(Hj, mv(Rt, [0, 0, -p.thigh]));
      const An = add(K, mv(mm(Rt, Rx(-g('knee', 'bend', s))), [0, 0, -p.shin]));
      lows.push(sphLow(K, p.ball.knee), sphLow(An, p.r.sh[1]));
    }
    hz = (A.seat ?? 0) - Math.min(...lows);
    if (look) look = toBody(look);
  }
  if (look) {   // 시선: 목으로 돌리고, 넘치면 가슴으로(±30°)
    const eye0 = add(N(), mv(Rc, [0, p.headR * 0.5, p.neckL + p.headR * 1.1]));
    const d = mv([[...col(Rc, 0)], [...col(Rc, 1)], [...col(Rc, 2)]], sub(look, eye0));   // 가슴 틀 기준
    const yaw = Math.atan2(d[0], d[1]) / D, pitch = Math.atan2(d[2], Math.hypot(d[0], d[1])) / D;
    neckTurn = clamp(yaw, -80, 80);
    if (Math.abs(yaw) > 80) chestTurn = clamp(chestTurn + yaw - neckTurn, -35, 35);
    neckNod = clamp(-pitch, -50, 65);
    Rc = chestR();
    // 기댄·숙인 몸에서 고개를 돌리면 얼굴이 옆으로 눕는다 → 목을 기울여 두 눈을 수평으로(시선 방향은 그대로). 직접 준 tilt는 여기에 더한다. 누운 몸은 그대로
    if (!Q) {
      const R0 = mm(Rc, tR(neckNod, 0, neckTurn));
      neckTilt = clamp(neckTilt + Math.atan2(R0[2][0], R0[2][2]) / D, -35, 35);
    }
  }
  const Nb = N();
  const Rn = mm(Rc, tR(neckNod / 2, neckTilt / 2, neckTurn / 2));
  const Rh = mm(Rc, tR(neckNod, neckTilt, neckTurn));
  const neckTop = add(Nb, mv(Rn, [0, 0, p.neckL]));
  const headC = add(neckTop, mv(Rh, [0, p.headR * 0.08, p.headR * 0.95]));
  const J = { root: root0, L, N: Nb, neckTop, headC, Rw, Rc, Rh };
  // 다리(뿌리 틀에 붙음)
  const legFK = (s) => {
    const m = s === 'r' ? 1 : -1;
    const Hj = add(root0, [m * p.hipW / 2, 0, -p.hipDrop]);
    const Rt = mm(Ry(-m * g('hip', 'side', s)), Rx(g('hip', 'fwd', s)), Rz(-m * g('hip', 'twist', s)));
    const K = add(Hj, mv(Rt, [0, 0, -p.thigh]));
    const Rs = mm(Rt, Rx(-g('knee', 'bend', s)));
    const An = add(K, mv(Rs, [0, 0, -p.shin]));
    const Rf = mm(Rs, Rx(-g('ankle', 'point', s)));
    return { Hj, K, A: An, Rt, Rs, Rf };
  };
  // 무릎은 앞(+y)으로. 굽힘 축 = 정강이 × 허벅지(앞으로 굽는 팔꿈치와 반대). 발은 바닥과 평행
  const legIK = (s, Hj, ankleT) => {
    const m = s === 'r' ? 1 : -1;
    const r = ik2(Hj, ankleT, p.thigh, p.shin, [m * 0.15, 1, 0]);
    const u = nrm(sub(r.M, Hj)), fa = nrm(sub(r.E, r.M));
    const c0 = cross(fa, u), ax = len(c0) < 1e-3 ? [1, 0, 0] : nrm(c0);
    return { Hj, K: r.M, A: r.E, Rt: boneFrame(u, ax), Rs: boneFrame(fa, ax), Rf: Rz(0), gap: r.gap };
  };
  const legs = { l: legFK('l'), r: legFK('r') };
  const soles = (lg) => [-0.25, 0.75].flatMap((fy) => [-1, 1].map((fx) => add(lg.A, mv(lg.Rf, [fx * p.footW / 2, fy * p.footL, -p.ankleH]))));
  // 바닥 맞추기
  let dz;
  if (A.base === 'sit') dz = (seatH + p.r.th[0]) - p.hipZ;
  else if (Q) dz = 0;   // 누운 자세는 끝에서 Q·hz로 놓는다
  else {
    const low = Math.min(...['l', 'r'].flatMap((s) => [...soles(legs[s]).map((q) => q[2]), legs[s].K[2] - p.ball.knee]));
    dz = -low;
  }
  const shift = (q) => add(q, [0, 0, dz]);
  for (const k of ['root', 'L', 'N', 'neckTop', 'headC']) J[k] = shift(J[k]);
  for (const s of ['l', 'r']) for (const k of ['Hj', 'K', 'A']) legs[s][k] = shift(legs[s][k]);
  // 팔: 목표가 있으면 역운동학, 없으면 각도
  const arms = {};
  const landmark = (name) => {
    const s = name.endsWith('_l') ? 'l' : name.endsWith('_r') ? 'r' : null, m = s === 'r' ? 1 : -1;
    switch (name.replace(/_[lr]$/, '')) {
      case 'head': return add(J.headC, mv(Rh, [0, 0, p.headR]));
      case 'mouth': return add(J.headC, mv(Rh, [0, p.headR * 1.05, -p.headR * 0.45]));
      case 'ear': return add(J.headC, mv(Rh, [m * p.headR * 0.95, 0, 0]));
      case 'chest': return add(J.L, mv(Rc, [0, p.tD * 0.55, p.Lc * 0.6]));
      case 'belly': return add(J.root, mv(Rw, [0, p.tD * 0.55 + p.belly * 0.1, p.Lp * 0.8]));
      case 'shoulder': return add(J.N, mv(Rc, [m * p.shW / 2, 0, p.ball.shoulder * 0.95 - 0.02 * p.H]));
      case 'hip': return add(J.root, mv(Rw, [m * p.pelvisW / 2, 0, 0.02 * p.H]));
      case 'thigh': { const lg = legs[s]; return add(scl(add(lg.Hj, lg.K), 0.5), mv(lg.Rt, [0, -p.r.th[0], 0]).map((v, i) => (i === 2 ? Math.abs(v) : v))); }
      case 'knee': { const lg = legs[s]; return add(lg.K, [0, 0, p.ball.knee]); }
      case 'hand': if (!arms[s]) throw new Error(`${who}: ${name}은 아직 못 씀(왼손을 먼저 푼다 — 오른손 목표로 hand_l은 된다)`); return add(arms[s].W, mv(arms[s].Rh, [0, 0, -p.handL * 0.45]));
      default: throw new Error(`${who}: 모르는 몸 기준점 "${name}" (쓸 수 있는 것: ${LANDMARKS.join(', ')})`);
    }
  };
  const inBody = (q) => (Q ? toBody(q) : q);   // 좌표 목표(인물 기준)는 누운 자세면 몸 좌표로. 몸 기준점은 이미 몸 좌표
  const resolveT = (t) => (typeof t === 'string' ? landmark(t) : Array.isArray(t) ? inBody(t) : t?.at !== undefined ? (typeof t.at === 'string' ? add(landmark(t.at), t.off ?? [0, 0, 0]) : inBody(add(t.at, t.off ?? [0, 0, 0]))) : null);
  // 발 목표(발바닥 가운데). 앉은 자세는 발이 바닥 아래로 들어가면 발목을 바닥에 놓도록 무릎을 올린다(floor:false면 그대로 — 발이 뜬다)
  for (const s of ['l', 'r']) {
    const tgt = targets[`foot_${s}`];
    if (tgt) {
      const lg = legIK(s, legs[s].Hj, add(resolveT(tgt), [0, -p.footL * 0.15, p.ankleH]));
      if (lg.gap > 0.03) warn.push(`${who} foot_${s} 목표에 ${Math.round(lg.gap * 100)}cm 못 미침`);
      legs[s] = lg;
    } else if (A.base === 'sit' && A.floor !== false) {
      const low = Math.min(...soles(legs[s]).map((q) => q[2]));
      if (low < -0.01) legs[s] = legIK(s, legs[s].Hj, [legs[s].A[0], legs[s].A[1] + 0.03, p.ankleH]);
    }
  }
  // 방향 이름 → 몸 좌표. up·down은 세상 기준, 나머지는 내 몸통 기준(in = 몸 안쪽). 배열은 인물 기준 [x, y, z]
  const dirOf = (v, m, what) => {
    if (!v) return null;
    const w = (q) => nrm(Q ? mv(T3(Q), q) : q);
    if (Array.isArray(v)) return w(v);
    const body = { out: [m, 0, 0], in: [-m, 0, 0], front: [0, 1, 0], back: [0, -1, 0], head: [0, 0, 1], feet: [0, 0, -1] }[v];
    if (body) return nrm(mv(Rc, body));
    if (v === 'up' || v === 'down') return w([0, 0, v === 'up' ? 1 : -1]);
    warn.push(`${who} ${what} 방향 "${v}"를 모름(up·down·in·out·front·back·head·feet 또는 [x,y,z])`);
    return null;
  };
  for (const s of ['l', 'r']) {
    const m = s === 'r' ? 1 : -1;
    const S = add(J.N, mv(Rc, [m * p.shW / 2, 0, -0.02 * p.H]));
    const tgt = resolveT(targets[`hand_${s}`]);
    const wb = g('wrist', 'bend', s), wt = g('wrist', 'twist', s);
    const wristR = mm(Rz(m * wt), Ry(m * wb));
    let shape = handShape(j[`hand_${s}`]);
    if (!shape) { warn.push(`${who} hand_${s} 모양을 모름(${Object.keys(HANDS).join('·')}) — relax`); shape = handShape('relax'); }
    const bones = handBones(p, shape, m);
    if (tgt) {
      // 손목 = 목표 - 손 틀 × 닿는 점. 손 틀은 아래팔을 따라가므로(palm·fingers를 주면 그 방향) 되풀이해 맞춘다
      const opt = targets[`hand_${s}`] ?? {};
      const palm = dirOf(opt.palm, m, 'palm'), tips = dirOf(opt.fingers, m, 'fingers');
      const pole = dirOf(opt.elbow, m, 'elbow') ?? mv(Rc, [m * 0.45, -1, -0.6]);
      let W = sub(tgt, scl(nrm(sub(tgt, S)), p.handL * 0.45)), r, u, fa, Ru, Rf, Rh2;
      for (let it = 0; it < 24; it++) {
        r = ik2(S, W, p.upper, p.fore, pole);
        u = nrm(sub(r.M, S)); fa = nrm(sub(r.E, r.M));
        let ax = cross(u, fa);
        if (len(ax) < 1e-3) ax = cross(u, mv(Rc, [0, -1, 0]));
        ax = nrm(ax);
        Ru = boneFrame(u, ax); Rf = boneFrame(fa, ax);
        if (palm || tips) {
          const n = palm ?? scl(col(Rf, 0), -m);
          const flat = (q) => sub(q, scl(n, dot(q, n)));
          let fd = flat(tips ?? fa);
          if (len(fd) < 0.15) fd = flat(col(Rf, 1));
          Rh2 = palm ? boneFrame(fd, scl(n, -m)) : boneFrame(tips, col(Rf, 0));
        } else Rh2 = mm(Rf, wristR);
        const W2 = sub(tgt, mv(Rh2, bones.touch));
        const step = len(sub(W2, W));
        W = it < 8 ? W2 : scl(add(W, W2), 0.5);   // 손목 방향이 오락가락하면 반씩 다가간다
        if (step < 5e-4) break;
      }
      const miss = len(sub(add(r.E, mv(Rh2, bones.touch)), tgt));
      if (miss > 0.03) warn.push(`${who} hand_${s} 목표에 ${Math.round(miss * 100)}cm 못 미침 — 사람을 목표 쪽으로 옮기거나 몸을 더 숙이세요`);
      if (palm || tips) {
        const fd = scl(col(Rh2, 2), -1), kink = Math.acos(clamp(dot(fd, fa), -1, 1)) / D;
        if (kink > 80) warn.push(`${who} hand_${s} 손목이 ${Math.round(kink)}° 꺾임(80°까지) — palm·fingers를 아래팔 방향에 가깝게, 또는 elbow로 팔꿈치를 옮기세요`);
        // 비틀림: 손을 아래팔 방향으로 펴 놓고 잰 손바닥 돌림(손목 twist와 같은 값)
        const k = cross(fd, fa), sn = len(k), cs = dot(fd, fa);
        const unb = (q) => (sn < 1e-6 ? q : (() => { const a = scl(k, 1 / sn); return add(add(scl(q, cs), scl(cross(a, q), sn)), scl(a, dot(a, q) * (1 - cs))); })());
        const x1 = unb(col(Rh2, 0)), tw = m * Math.atan2(dot(x1, col(Rf, 1)), dot(x1, col(Rf, 0))) / D;
        if (tw < -100 || tw > 120) warn.push(`${who} hand_${s} 손목 비틀림 ${Math.round(tw)}°(-90~100) — 손바닥 방향이 팔과 맞지 않음. elbow나 palm을 바꾸세요`);
      }
      const bend = 180 - Math.acos(clamp(dot(scl(u, -1), fa), -1, 1)) / D;
      if (bend > 150) warn.push(`${who} hand_${s} 목표가 너무 가까움(팔꿈치 ${Math.round(bend)}°)`);
      arms[s] = { S, E: r.M, W: r.E, Ru, Rf, Rh: Rh2, ik: true };
    } else {
      const Ru = mm(Rc, Ry(-m * g('shoulder', 'side', s)), Rx(g('shoulder', 'fwd', s)), Rz(m * g('shoulder', 'twist', s)));
      const E = add(S, mv(Ru, [0, 0, -p.upper]));
      const Rf = mm(Ru, Rx(g('elbow', 'bend', s)));
      const W = add(E, mv(Rf, [0, 0, -p.fore]));
      arms[s] = { S, E, W, Ru, Rf, Rh: mm(Rf, wristR) };
    }
    arms[s].bones = bones;
    arms[s].grip = add(arms[s].W, mv(arms[s].Rh, bones.touch));   // 손에 쥔 소품의 원점
  }
  const eye = add(J.headC, mv(Rh, [0, p.headR * 0.72, p.headR * 0.18]));
  const low = Math.min(...['l', 'r'].flatMap((s) => soles(legs[s]).map((q) => q[2])));
  if (A.base === 'sit' && low < -0.03) warn.push(`${who} 발이 바닥 아래로 ${Math.round(-low * 100)}cm 들어감`);
  if (Q) {   // 눕히기: 모든 위치·틀을 Q·hz로
    const P = toWorld, R = (M) => mm(Q, M);
    const Jw = { root: P(J.root), L: P(J.L), N: P(J.N), neckTop: P(J.neckTop), headC: P(J.headC), Rw: R(J.Rw), Rc: R(J.Rc), Rh: R(J.Rh) };
    const legsW = {}, armsW = {};
    for (const s of ['l', 'r']) {
      const lg = legs[s], a = arms[s];
      legsW[s] = { ...lg, Hj: P(lg.Hj), K: P(lg.K), A: P(lg.A), Rt: R(lg.Rt), Rs: R(lg.Rs), Rf: R(lg.Rf) };
      armsW[s] = { ...a, S: P(a.S), E: P(a.E), W: P(a.W), grip: P(a.grip), Ru: R(a.Ru), Rf: R(a.Rf), Rh: R(a.Rh) };
    }
    return { p, J: Jw, legs: legsW, arms: armsW, eye: P(eye), warn, base: A.base, landmark: (n) => P(landmark(n)) };
  }
  return { p, J, legs, arms, eye, warn, base: A.base, landmark };
}

// ── forma 출력 ────────────────────────────────────────────
const SKIN = [0.78, 0.70, 0.62];
const v3 = (q) => q.map(f).join(', ');
const rotS = (R) => { const e = euler(R); return e.every((x) => Math.abs(x) < 1e-4) ? '' : ` | rot(${e.map(f).join(', ')})`; };
/** 풀린 자세 → forma 줄. 부위마다 따로 이름을 붙여 장면 노드로 내보낸다(불리언 없음) */
export function figureForma(id, s, color) {
  const { p, J, legs, arms } = s;
  const L = [];
  const body = MAT(id, color), joint = MAT(`${id}_joint`, color.map((x) => x * 0.62), 0.6), skin = MAT('skin', SKIN, 0.6);
  const part = (name, prim, R, C, mat) => L.push(`${id}_${name} = ${prim}${R ? rotS(R) : ''} | move(${v3(C)}) | ${mat}`);
  const ell = (name, C, R, [a, b, c], mat) => part(name, `sphere(1, segs=20) | scale(${f(a)}, ${f(b)}, ${f(c)})`, R, C, mat);
  const seg = (name, P, Q, r0, r1, mat, n = 14) => { const d = sub(Q, P), h = len(d); if (h < 1e-4) return; part(name, `cone(${f(r0)}, ${f(r1)}, ${f(h)}, segs=${n})`, alongZ(d), scl(add(P, Q), 0.5), mat); };
  const ball = (name, C, r, mat, n = 14) => part(name, `sphere(${f(r)}, segs=${n})`, null, C, mat);
  // 몸통
  ell('pelvis', add(J.root, mv(J.Rw, [0, 0, 0.012 * p.H])), J.Rw, [p.pelvisW / 2, p.tD * 0.47, 0.072 * p.H], body);
  ell('belly', add(J.root, mv(J.Rw, [0, p.belly * 0.05, p.Lp * 0.75])), J.Rw, [p.pelvisW * 0.43, p.tD * 0.44 + p.belly * 0.06, p.Lp * 0.62], body);
  ell('chest', add(J.L, mv(J.Rc, [0, 0, p.Lc * 0.52])), J.Rc, [p.shW * 0.44, p.tD * 0.5, p.Lc * 0.52], body);
  seg('neck', J.N, J.neckTop, p.r.neck, p.r.neck * 0.9, skin);
  // 머리: 얼굴 방향은 눈 점 두 개와 코로, 뒤통수는 머리카락. 예전의 가로 검은 띠는 작은 머리에서 선글라스로 그려져서 쓰지 않는다
  const hr = p.headR;
  part('head', `sphere(${f(hr)}, segs=20) | scale(0.92, 1, 1.12)`, J.Rh, J.headC, skin);
  part('nose', `cone(${f(hr * 0.24)}, 0, ${f(hr * 0.42)}, segs=8) | rot(-90, 0, 0) | move(0, ${f(hr * 0.9)}, ${f(-hr * 0.12)})`, J.Rh, J.headC, skin);
  for (const [sd, m] of [['l', -1], ['r', 1]]) part(`eye_${sd}`, `sphere(${f(hr * 0.12)}, segs=10) | move(${f(m * hr * 0.32)}, ${f(hr * 0.88)}, ${f(hr * 0.16)})`, J.Rh, J.headC, MAT('eyes', [0.05, 0.05, 0.06], 0.4));
  part('hair', `sphere(${f(hr * 1.04)}, segs=20) | scale(0.94, 1, 1.12) | cut(box(1, 1, 1) | move(0, ${f(0.5 + hr * 0.2)}, 0)) | cut(box(1, 1, 1) | move(0, 0, ${f(-0.5 + hr * 0.05)}))`, J.Rh, J.headC, MAT('hair', [0.16, 0.12, 0.1], 0.8));
  // 팔
  for (const sd of ['l', 'r']) {
    const a = arms[sd], m = sd === 'r' ? 1 : -1;
    ball(`shoulder_${sd}`, a.S, p.ball.shoulder, joint);
    seg(`upperarm_${sd}`, a.S, a.E, p.r.ua[0], p.r.ua[1], body);
    ball(`elbow_${sd}`, a.E, p.ball.elbow, joint);
    seg(`forearm_${sd}`, a.E, a.W, p.r.fa[0], p.r.fa[1], body);
    ball(`wrist_${sd}`, a.W, p.ball.wrist, joint);
    // 손: 손바닥(안쪽 -m x) + 네 손가락(한 덩어리로 굽음) + 엄지(+y). 손 틀의 -z가 손끝
    const H = (q) => add(a.W, mv(a.Rh, q));
    const t = p.handT, w = p.handW, hl = p.handL, b = a.bones;
    part(`hand_${sd}`, `box(${f(t * 0.95)}, ${f(w * 0.94)}, ${f(hl * 0.46)})`, a.Rh, H([0, 0, -hl * 0.27]), skin);
    const bone = (name, [A0, A1, A2, r]) => {
      ball(`${name}0_${sd}`, H(A0), r * 1.08, skin, 8);
      seg(`${name}1_${sd}`, H(A0), H(A1), r * 1.05, r, skin, 8);
      ball(`${name}2_${sd}`, H(A1), r * 1.02, skin, 8);
      seg(`${name}3_${sd}`, H(A1), H(A2), r, r * 0.82, skin, 8);
      ball(`${name}4_${sd}`, H(A2), r * 0.84, skin, 8);
    };
    b.fingers.forEach((q, i) => bone(`finger${i}`, q));
    bone('thumb', b.thumb);
  }
  // 다리
  for (const sd of ['l', 'r']) {
    const lg = legs[sd];
    seg(`thigh_${sd}`, lg.Hj, lg.K, p.r.th[0], p.r.th[1], body);
    ball(`knee_${sd}`, lg.K, p.ball.knee, joint);
    seg(`shin_${sd}`, lg.K, lg.A, p.r.sh[0], p.r.sh[1], body);
    ball(`ankle_${sd}`, lg.A, p.ball.ankle, joint);
    part(`foot_${sd}`, `box(${f(p.footW)}, ${f(p.footL)}, ${f(p.ankleH)})`, lg.Rf, add(lg.A, mv(lg.Rf, [0, p.footL * 0.25, -p.ankleH * 0.5])), MAT(`${id}_shoe`, [0.12, 0.12, 0.13], 0.7));
  }
  return L.join('\n');
}

/** 모델 이름 = char_<id>_<자세 이름>_<forma 내용 지문>. 모양이 같으면 이름이 같고, 자세·체형이 바뀌면 이름이 바뀐다(앱의 "다시 렌더 필요") */
export function figureName(id, A, text) {
  return `char_${id}_${String(A.name).replace(/[^A-Za-z0-9]/g, '')}_${createHash('md5').update(text).digest('hex').slice(0, 6)}`;
}
