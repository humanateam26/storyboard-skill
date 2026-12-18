// 카메라: 콘티의 샷 크기·렌즈와 씬의 배치(상태·피사체·방위)로 시작·끝 카메라를 계산한다.
// 좌표는 평면 좌표(x=동, y=북, z=위, m). 방위 0=북, 90=동, 180=남, 270=서.
import { eyeZ } from './mannequin.mjs';

export const W = 1680, HPX = 720;                       // 21:9
export const SENSOR_W = 36, SENSOR_H = 36 / (21 / 9);   // 풀프레임 가로 36mm를 21:9로 크롭
export const FPS = 24;
// 샷 크기 → 피사체 위치의 세로 화면 높이(m). 씬 SIZE_H로 덮어쓸 수 있다.
export const SIZE_H = { ECU: 0.12, 'Tight CU': 0.26, CU: 0.38, MCU: 0.56, MS: 0.9, '2 MS': 1.05, '2 MCU': 0.68, 'Group MS': 1.4, MWS: 1.7, FS: 2.4, WS: 6, VWS: 60, EWS: 120 };

// DOF 프리셋의 f값 범위("f/2–2.8") → 기하 평균(1자리). 범위가 없으면(예: Rack Focus) 2.8
export function presetN(fstr) {
  const m = String(fstr ?? '').match(/(\d+(?:\.\d+)?)\s*[–\-~]\s*(\d+(?:\.\d+)?)/) || String(fstr ?? '').match(/f\/(\d+(?:\.\d+)?)/);
  if (!m) return 2.8;
  return m[2] ? Math.round(Math.sqrt(+m[1] * +m[2]) * 10) / 10 : +m[1];
}

const rad = (d) => (d * Math.PI) / 180;
export const dirAz = (az) => [Math.sin(rad(az)), Math.cos(rad(az))];
export const sub = (a, b) => a.map((v, i) => v - b[i]);
export const addv = (a, b) => a.map((v, i) => v + b[i]);
export const mul = (a, k) => a.map((v) => v * k);
export const len = (a) => Math.hypot(...a);
export const norm = (a) => mul(a, 1 / len(a));
export const vfov = (mm) => (2 * Math.atan(SENSOR_H / 2 / mm) * 180) / Math.PI;

// eyeOf(id, c, state, cast) / handOf(id, side, c, state, cast): 관절 마네킹의 눈·손(평면 좌표). 없으면 예전 마네킹 눈높이
export function makeCamera({ CAST, STATES, SIZE_H: sizeOverride = {}, eyeOf = null, handOf = null }) {
  const SIZES = { ...SIZE_H, ...sizeOverride };
  // face: 이 샷에서만 바라보는 방위, at: 이 샷에서만 옮긴 위치([x,y]) 또는 덮어쓸 값({pos, pose, a, z})
  function castOf(state, face, at) {
    const out = {};
    for (const [id, c] of Object.entries(STATES[state].cast)) out[id] = { ...c, a: face?.[id] ?? c.a, ...(Array.isArray(at?.[id]) ? { pos: at[id] } : at?.[id] ?? {}) };
    return out;
  }
  // 인물에 붙은 소품(on): 그 인물 앞 fwd m, 발에서 h m 높이, 몸 방향으로 돌림
  // 손에 쥔 소품(on + hand:'l'|'r', state를 알 때): 소품 원점 = 그 손의 손바닥 가운데
  function heldPos(p, cast, state) {
    if (!p.on) return { pos: p.pos, z: p.z, rot: p.rot };
    const c = cast[p.on], u = dirAz(c.a);
    if (p.hand && handOf && state) {
      const h = handOf(p.on, p.hand, c, state, cast);
      return { pos: [h[0], h[1]], z: h[2] + (p.h ?? 0), rot: [0, -c.a, 0] };
    }
    return { pos: [c.pos[0] + u[0] * p.fwd, c.pos[1] + u[1] * p.fwd], z: c.z + p.h, rot: [0, -c.a, 0] };
  }
  function point(ref, state, cast) {
    if (Array.isArray(ref)) return ref;
    if (typeof ref === 'string' && ref.startsWith('prop:')) {
      const p = heldPos(STATES[state].props[ref.slice(5)], cast, state);
      return [...p.pos, p.z];
    }
    const c = cast[ref];
    if (!c) throw new Error(`${state}: 배치에 없는 인물 ${ref}`);
    if (eyeOf) return eyeOf(ref, c, state, cast);   // 숙이면 눈도 내려가고 앞으로 나온다
    return [c.pos[0], c.pos[1], c.z + eyeZ(CAST[ref], c.pose)];
  }

  function frameCam(sh) {
    const [, size, mm, , , , , state, o] = sh;
    const cast = castOf(state, o.face, o.at);
    let pos, tgt;
    const hf = SENSOR_W / mm / 2, vf = SENSOR_H / mm / 2;
    if (o.pos) {
      pos = o.pos;
      tgt = typeof o.tgt === 'string' ? point(o.tgt, state, cast) : o.tgt;
    } else if (o.pov) {
      const e = point(o.pov, state, cast);
      tgt = o.tgt;
      const dv = norm([tgt[0] - e[0], tgt[1] - e[1]]);
      pos = [e[0] + dv[0] * 0.35, e[1] + dv[1] * 0.35, e[2]];
    } else {
      const subs = (Array.isArray(o.s) ? o.s : [o.s]).map((r) => ({ r, p: point(r, state, cast) }));
      const c0 = subs.reduce((acc, s) => addv(acc, mul(s.p, 1 / subs.length)), [0, 0, 0]);
      const H = o.H ?? SIZES[size];
      if (H === undefined) throw new Error(`${sh[0]}: 샷 크기 "${size}"의 화면 높이를 모름 — 씬 SIZE_H나 샷의 H로 지정`);
      const d = (H / 2) / vf;
      const first = subs[0].r;
      const facing = typeof first === 'string' && cast[first] ? cast[first].a : o.sa ?? 0;
      const az = o.az ?? facing + (o.rel ?? 0);
      const u = dirAz(az);
      pos = [c0[0] + u[0] * d, c0[1] + u[1] * d, c0[2] + (o.dz ?? 0)];
      // 화면 배치: 단독 샷은 바라보는 쪽에 여유(lead room)
      const look = norm([-u[0], -u[1]]);
      const right = [look[1], -look[0]];
      const fdir = dirAz(facing);
      const lead = (fdir[0] * right[0] + fdir[1] * right[1]) > 0 ? -1 : 1;
      const sx = o.sx ?? (subs.length === 1 && typeof first === 'string' ? lead * 0.3 : 0);
      const sy = o.sy ?? (H <= 2.5 ? 1 / 3 : 0);
      const halfW = d * hf, halfH = d * vf;
      tgt = [c0[0] - right[0] * sx * halfW, c0[1] - right[1] * sx * halfW, c0[2] - sy * halfH];
      if (o.aim) tgt = point(o.aim, state, cast);
    }
    return { pos, tgt, cast };
  }

  // 무빙(mv): to{pos,tgt} push back track[dx,dy] truck pan arc crane
  function endCam(sh, start) {
    const o = sh[8], mv = o.mv;
    if (!mv) return null;
    let { pos, tgt } = start;
    const state = sh[7];
    const look = sub(tgt, pos);
    const lookH = norm([look[0], look[1]]);
    const right = [lookH[1], -lookH[0]];
    if (mv.to) {
      if (mv.to.pos) pos = mv.to.pos;
      if (mv.to.tgt) tgt = typeof mv.to.tgt === 'string' ? point(mv.to.tgt, state, start.cast) : mv.to.tgt;
    }
    if (mv.push) pos = addv(pos, mul(look, mv.push));
    if (mv.back) { const b = [-lookH[0] * mv.back, -lookH[1] * mv.back, 0]; pos = addv(pos, b); tgt = addv(tgt, b); }
    if (mv.track) { const t = [mv.track[0], mv.track[1], 0]; pos = addv(pos, t); tgt = addv(tgt, t); }
    if (mv.truck) { const t = [right[0] * mv.truck, right[1] * mv.truck, 0]; pos = addv(pos, t); tgt = addv(tgt, t); }
    if (mv.pan) {
      const v = sub(tgt, pos), a = rad(mv.pan);
      tgt = addv(pos, [v[0] * Math.cos(a) + v[1] * Math.sin(a), -v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]]);
    }
    if (mv.arc) {
      const v = sub(pos, tgt), a = rad(mv.arc);
      pos = addv(tgt, [v[0] * Math.cos(a) + v[1] * Math.sin(a), -v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]]);
    }
    if (mv.crane) pos = addv(pos, [0, 0, mv.crane]);
    return { pos, tgt };
  }

  function focusDist(ref, camPos, tgt, state, cast) {
    if (ref === 'far') return 500;
    if (ref === 'tgt') return len(sub(tgt, camPos));
    if (typeof ref === 'number') return ref;
    return len(sub(point(ref, state, cast), camPos));
  }
  return { castOf, heldPos, point, frameCam, endCam, focusDist };
}

// DOF = 실제 렌즈 ×2 (DESIGN §5.4, §6.7 19번 시험에서 K=2 채택).
// 실제 착란원 지름(px) ≈ f²/(N·F) × (가로 px / 36mm).
// FormFrame 블러 반지름 = |1-F/d| × aperture × 8 px(최대 16)이므로, 지름 d_px를 내려면 aperture = d_px / 16.
// 예전 식(d_px를 그대로 넣고 6에서 자름)은 ×8을 빼먹어 실제보다 2~6배 흐렸다.
export const DOF_K = 2;
// 렌더러 보정(환경 변수, 없으면 위 식 그대로):
//   STORYBOARD_DOF_SCALE=<배수>  콘티로 계산한 aperture에 곱한다.
//   STORYBOARD_DOF_MAX=<수>      그 위로는 자른다.
// FormFrame CPU 렌더러는 같은 aperture에서 GPU보다 4배쯤 약하게 흐리고, aperture 8 근처부터 잔상(겹쳐 보임)이 생긴다.
// 공용 서버(CPU 렌더)는 ×2, 최대 6 (2026-12-15 S38 03-B·17-F에서 4·6·8·10 비교).
const DOF_SCALE = Number(process.env.STORYBOARD_DOF_SCALE) || 1;
const DOF_MAX = Number(process.env.STORYBOARD_DOF_MAX) || Infinity;
export function aperture(mm, N, F) {
  const a = (DOF_K * ((mm * mm) / (N * F * 1000)) * (W / SENSOR_W)) / 16;
  return Math.min(a * DOF_SCALE, DOF_MAX);
}
