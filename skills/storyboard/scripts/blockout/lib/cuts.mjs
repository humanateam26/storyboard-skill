// 30도 법칙: 같은 대상을 이어 찍는 두 숏이 카메라 회전 30° 미만이고 화면 크기 변화도 작으면 점프 컷처럼 보인다.
// 카메라·사람 배치 계산(cams/check)에서 쓴다. 렌더 없이 좌표만 본다.

const sub = (a, b) => a.map((x, i) => x - b[i]);
const len = (v) => Math.hypot(...v);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const deg = (r) => (r * 180) / Math.PI;
const validVec = (v) => Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const validCam = (c) => Boolean(c) && validVec(c.pos) && validVec(c.target);
const validFov = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Pairs of consecutive shots that look like a jump cut: same subject (camera targets closer than half the larger
 * frame height, which counts as 1.2 m at most: 0.5 × min(max(ha, hb), 1.2)), camera turned less than 30° around the subject and
 * frame-height ratio under 1.8. shots are in cut-table order; a shot without a camera breaks the chain implicitly.
 * Skips when loc differs or the second shot's cut-table desc contains "의도한 점프컷".
 * Returns [{ from, to, angle, ratio }] — angle in whole degrees (29 at most), ratio to 2 decimals.
 */
export function cutJumps(shots) {
  const out = [];
  if (!Array.isArray(shots)) return out;
  for (let i = 0; i + 1 < shots.length; i++) {
    const a = shots[i], b = shots[i + 1];
    if (!a || !b) continue;
    if ((a.loc ?? '') !== (b.loc ?? '')) continue;
    if (String(b.desc ?? '').includes('의도한 점프컷')) continue;
    const ca = a.cam_b ?? a.cam_a;
    const cb = b.cam_a;
    if (!validCam(ca) || !validCam(cb) || !validFov(a.fov_v) || !validFov(b.fov_v)) continue;
    const da = len(sub(ca.target, ca.pos));
    const db = len(sub(cb.target, cb.pos));
    const ha = 2 * da * Math.tan((a.fov_v * Math.PI) / 360);   // frame height at the subject, metres
    const hb = 2 * db * Math.tan((b.fov_v * Math.PI) / 360);
    if (!(ha > 0 && hb > 0)) continue;
    const gap = len(sub(ca.target, cb.target));
    const sameSubject = gap < 0.5 * Math.min(Math.max(ha, hb), 1.2);
    if (!sameSubject) continue;
    const va = sub(ca.pos, ca.target), vb = sub(cb.pos, cb.target);
    const angle = deg(Math.acos(Math.max(-1, Math.min(1, dot(va, vb) / len(va) / len(vb)))));
    const ratio = Math.max(ha, hb) / Math.min(ha, hb);
    if (angle < 30 && ratio < 1.8) out.push({ from: a.id, to: b.id, angle: Math.min(29, Math.round(angle)), ratio: Math.round(ratio * 100) / 100 });
  }
  return out;
}
