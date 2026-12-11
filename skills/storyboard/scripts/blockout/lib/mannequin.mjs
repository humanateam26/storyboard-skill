// 인물 마네킹: 체형 값(kind M/F, 키 H, build)으로 서기·앉기 모델을 forma 스크립트로 만든다.
// 원점 = 발(앉으면 엉덩이) 중심, +y를 바라본다. 검은 눈 띠와 코가 있는 쪽이 정면.
import { f, MAT } from './forma.mjs';

export function dims(c) {
  const H = c.H, b = c.build;
  const female = c.kind === 'F';
  return {
    H, female,
    headR: 0.06 * H,
    legLen: 0.47 * H,
    torsoLen: 0.32 * H,
    neck: 0.04 * H,
    shW: (female ? 0.21 : 0.25) * H * b,
    tD: (female ? 0.125 : 0.135) * H * Math.sqrt(b),
    hipW: (female ? 0.2 : 0.19) * H * b,
  };
}
// 눈(머리 중심) 높이·가슴 높이 — 발(또는 앉은 바닥) 기준
export function eyeZ(c, pose) {
  const d = dims(c);
  return pose === 'sit' ? 0.5 + d.torsoLen + d.neck + d.headR : d.legLen + d.torsoLen + d.neck + d.headR;
}
export function chestZ(c, pose) {
  const d = dims(c);
  return pose === 'sit' ? 0.5 + d.torsoLen * 0.7 : d.legLen + d.torsoLen * 0.7;
}

const SKIN = [0.78, 0.70, 0.62];
// prefix: 변수 접두사, clothes: {name, c}, xf: 배치 변환(" | rot(..) | move(..)"), export_: false면 숨은 변수(템플릿)
export function person(prefix, c, pose, clothes, xf = '', export_ = true, SEAT_H = 0.42) {
  const d = dims(c);
  const p = `_${prefix}`;
  const L = [];
  const torsoZ0 = pose === 'sit' ? 0.5 : d.legLen - 0.02;
  if (pose === 'stand') {
    if (d.female) {
      const skirtLen = d.legLen * 0.55;
      L.push(`${p}a = cyl(${f(d.hipW * 0.22)}, ${f(d.legLen - skirtLen + 0.05)}, segs=10) | align_z0(0) | move(${f(-d.hipW * 0.25)},0,0)`);
      L.push(`${p}b = cyl(${f(d.hipW * 0.22)}, ${f(d.legLen - skirtLen + 0.05)}, segs=10) | align_z0(0) | move(${f(d.hipW * 0.25)},0,0)`);
      L.push(`${p}c = cone(${f(d.hipW * 0.72)}, ${f(d.hipW * 0.55)}, ${f(skirtLen + 0.04)}, segs=16) | scale(1, ${f(d.tD / d.hipW * 1.3)}, 1) | align_z0(${f(d.legLen - skirtLen)})`);
    } else {
      L.push(`${p}a = box(${f(d.hipW * 0.42)}, ${f(d.tD * 0.75)}, ${f(d.legLen)}) | align_z0(0) | move(${f(-d.hipW * 0.26)},0,0)`);
      L.push(`${p}b = box(${f(d.hipW * 0.42)}, ${f(d.tD * 0.75)}, ${f(d.legLen)}) | align_z0(0) | move(${f(d.hipW * 0.26)},0,0)`);
      L.push(`${p}c = box(${f(d.hipW)}, ${f(d.tD * 0.9)}, 0.12) | align_z0(${f(d.legLen - 0.1)})`);
    }
    const armL = d.torsoLen * 0.95, ax = d.shW / 2 + 0.035;
    L.push(`${p}d = box(0.075, 0.085, ${f(armL)}) | align_z0(${f(torsoZ0 + d.torsoLen - armL - 0.02)}) | move(${f(-ax)},0,0)`);
    L.push(`${p}e = box(0.075, 0.085, ${f(armL)}) | align_z0(${f(torsoZ0 + d.torsoLen - armL - 0.02)}) | move(${f(ax)},0,0)`);
  } else {
    L.push(`${p}a = box(${f(d.hipW)}, 0.46, 0.15) | align_z0(${SEAT_H + 0.005}) | move(0, 0.18, 0)`);
    L.push(`${p}b = box(${f(d.hipW * 0.85)}, 0.12, ${SEAT_H + 0.02}) | align_z0(0) | move(0, 0.38, 0)`);
    L.push(`${p}c = box(${f(d.hipW)}, ${f(d.tD)}, 0.12) | align_z0(0.45) | move(0,-0.05,0)`);
    const ax = d.shW / 2 + 0.035;
    L.push(`${p}d = box(0.075, 0.08, ${f(d.torsoLen * 0.55)}) | align_z0(${f(0.5 + d.torsoLen * 0.42)}) | move(${f(-ax)},-0.05,0)`);
    L.push(`${p}e = box(0.075, 0.08, ${f(d.torsoLen * 0.55)}) | align_z0(${f(0.5 + d.torsoLen * 0.42)}) | move(${f(ax)},-0.05,0)`);
    L.push(`${p}d2 = box(0.07, 0.3, 0.07) | align_z0(${f(0.5 + d.torsoLen * 0.4)}) | move(${f(-ax)},0.1,0)`);
    L.push(`${p}e2 = box(0.07, 0.3, 0.07) | align_z0(${f(0.5 + d.torsoLen * 0.4)}) | move(${f(ax)},0.1,0)`);
  }
  const ty = pose === 'sit' ? -0.05 : 0;
  L.push(`${p}t1 = box(${f(d.hipW * 0.95)}, ${f(d.tD)}, ${f(d.torsoLen * 0.5)}) | align_z0(${f(torsoZ0)}) | move(0,${ty},0)`);
  L.push(`${p}t2 = box(${f(d.shW)}, ${f(d.tD * 1.02)}, ${f(d.torsoLen * 0.52)}) | align_z0(${f(torsoZ0 + d.torsoLen * 0.48)}) | move(0,${ty},0)`);
  const parts = [`${p}a`, `${p}b`, `${p}c`, `${p}d`, `${p}e`, `${p}t1`, `${p}t2`];
  if (pose === 'sit') parts.push(`${p}d2`, `${p}e2`);
  const neckZ = torsoZ0 + d.torsoLen - 0.01;
  const headZ = neckZ + d.neck + d.headR;
  L.push(`${p}n = cyl(${f(d.headR * 0.45)}, ${f(d.neck + 0.03)}, segs=10) | align_z0(${f(neckZ - 0.01)}) | move(0,${ty},0)`);
  L.push(`${p}h = sphere(${f(d.headR)}) | scale(0.92, 1, 1.12) | move(0, ${ty}, ${f(headZ)})`);
  L.push(`${p}k = cone(${f(d.headR * 0.28)}, 0, ${f(d.headR * 0.55)}, rot=(-90,0,0), segs=8) | move(0, ${f(ty + d.headR * 0.85)}, ${f(headZ - d.headR * 0.1)})`);
  const pre = export_ ? '' : '_';
  L.push(`${pre}${prefix}_body = ${parts[0]} | ${parts.slice(1).map((q) => `add(${q})`).join(' | ')}${xf} | ${MAT(`${clothes.name}`, clothes.c)}`);
  L.push(`${pre}${prefix}_head = ${p}n | add(${p}h) | add(${p}k)${xf} | ${MAT('skin', SKIN, 0.6)}`);
  L.push(`${p}v = box(${f(d.headR * 1.25)}, ${f(d.headR * 0.5)}, ${f(d.headR * 0.28)}) | move(0, ${f(ty + d.headR * 0.72)}, ${f(headZ + d.headR * 0.18)})`);
  L.push(`${p}hr = sphere(${f(d.headR * 1.04)}) | scale(0.94, 1, 1.12) | cut(box(1, 1, 1) | move(0, ${f(0.5 + d.headR * 0.2)}, 0)) | cut(box(1, 1, 1) | move(0, 0, -0.5 + ${f(d.headR * 0.05)})) | move(0, ${f(ty)}, ${f(headZ)})`);
  L.push(`${pre}${prefix}_face = ${p}v${xf} | ${MAT('eyes', [0.05, 0.05, 0.06], 0.4)}`);
  L.push(`${pre}${prefix}_hair = ${p}hr${xf} | ${MAT('hair', [0.16, 0.12, 0.1], 0.8)}`);
  return L.join('\n');
}
