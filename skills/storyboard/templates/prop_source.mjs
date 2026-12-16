// 소품 원본 예시 (새 소품을 처음 만들 때 <draft>/source/prop.mjs로 복사해서 고쳐 쓴다)
// 형식: <스킬>/scripts/prop.mjs 머리말. forma 문법: node <스킬>/scripts/prop.mjs . spec
// 좌표: x=오른쪽, y=앞, z=위 (m). 원점 = 바닥 가운데.
//
// 이 예시: 리본을 두른 선물 상자(가로 0.34, 깊이 0.26, 높이 0.14m, 뚜껑이 0.02m 더 넓음)와 와인잔(돌림체 revolve)
// 실제 소품에 맞게 지우고 다시 쓴다. 근거와 추정은 source/notes.md에.

export const SIZE = [0.36, 0.28, 0.2];   // 가로, 깊이, 높이 (m): 확인 렌더 크기
export const ALPHA = { glass: 0.16 };
export const NOTE = '원점 = 상자 바닥 가운데, 앞 = +y(리본 매듭 쪽)';
export const REFS = [
  // 'H:/.../데이터셋/프랍/프랍_스웨터상자_턴어라운드.png',
];

export function buildProp({ add, f, MAT }) {
  const W = 0.34, D = 0.26, H = 0.14, LID = 0.045;
  const P = (pts) => `[${pts.map((p) => `(${p.map(f).join(',')})`).join(',')}]`;

  // 상자 몸통과 뚜껑(조금 더 넓게)
  add(`box_body = box(${W}, ${D}, ${H - LID + 0.005}) | align_z0(0) | ${MAT('paper', [0.82, 0.78, 0.7], 0.8)}`);
  add(`box_lid = box(${W + 0.02}, ${D + 0.02}, ${LID}) | align_z0(${H - LID}) | bevel(top_rim, 0.004) | ${MAT('lid', [0.86, 0.82, 0.74], 0.75)}`);
  // 리본: 가로·세로 띠 + 매듭(눌린 구 두 개)
  const ribbon = MAT('ribbon', [0.45, 0.05, 0.08], 0.5);
  add(`ribbon_x = box(${W + 0.024}, 0.03, ${H + 0.004}) | align_z0(-0.001) | ${ribbon}`);
  add(`ribbon_y = box(0.03, ${D + 0.024}, ${H + 0.004}) | align_z0(-0.001) | ${ribbon}`);
  add(`bow = sphere(0.035) | scale(1.4, 0.6, 0.5) | move(-0.03, 0.02, ${f(H + 0.012)}) | add(sphere(0.035) | scale(1.4, 0.6, 0.5) | move(0.03, 0.02, ${f(H + 0.012)})) | ${ribbon}`);

  // 와인잔(돌림체): 반지름·높이 윤곽선을 [r, z] 점으로 → revolve. 상자 오른쪽 옆에
  add(`glass = revolve(${P([[0, 0], [0.035, 0], [0.035, 0.004], [0.004, 0.012], [0.004, 0.09], [0.03, 0.1], [0.042, 0.14], [0.04, 0.19], [0.037, 0.19], [0.039, 0.14], [0.028, 0.105], [0, 0.1]])}, segs=36) | move(0.12, -0.2, 0) | ${MAT('glass', [0.82, 0.86, 0.9], 0.05)}`);

  return {};   // look: 확인 렌더 조명을 바꿀 때만(보통 없음)
}
