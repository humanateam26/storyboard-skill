// 장소 원본 예시 (새 장소를 처음 만들 때 <draft>/source/env.mjs로 복사해서 고쳐 쓴다)
// 형식: <스킬>/scripts/location.mjs 머리말. forma 문법: node <스킬>/scripts/location.mjs . spec
// 좌표: x=동, y=북, z=위 (m). 방위 0=북·90=동. forma 줄은 add()로 넣고, 이름 = 식 | 변환 | 재질.
//
// 이 예시: 10×8m 실내 바(북쪽 벽에 창, 서쪽에 바 카운터와 스툴, 동쪽에 소파와 테이블, 남쪽 출입문)
// 근거와 추정은 source/notes.md에 적는다.

// 재질: forma 기본색(선형 RGB 0~1) + 선택 FormFrame 셰이더·발광(look.material_overrides)
// 셰이더 예: wood_plank, plaster, fabric, glass, building_facade
const MATS = {
  floor: { c: [0.16, 0.1, 0.07], r: 0.4, o: { shader: 'wood_plank', secondary_color: [0.1, 0.06, 0.04], bump_scale: 0.6 } },
  wall: { c: [0.55, 0.52, 0.5], r: 0.8, o: { shader: 'plaster' } },
  glass: { c: [0.55, 0.62, 0.7], r: 0.05, o: { shader: 'glass' } },
  counter: { c: [0.08, 0.05, 0.04], r: 0.35 },
  top: { c: [0.75, 0.72, 0.68], r: 0.2 },
  metal: { c: [0.7, 0.55, 0.3], r: 0.3, m: 0.6 },
  sofa: { c: [0.35, 0.12, 0.1], r: 0.85, o: { shader: 'fabric' } },
  leaf: { c: [0.2, 0.32, 0.08], r: 0.7 },
  em_warm: { c: [1, 0.8, 0.55], r: 0.4, o: { emissive: [2.2, 1.6, 0.9] } },
};

export const ALPHA = { glass: 0.16 };   // 투명 재질(이름: 불투명도)
export const PLAN = { center: [0, 0], height: 16 };   // 위에서 보는 카메라: 공간 가운데와 높이(m)
export const ZONES = [   // 구역(이름은 연출 기준서 "방위와 구역"과 같게)
  { name: '바 카운터', at: [-3.2, 0.5], r: 2.2 },
  { name: '소파 자리', at: [3, -0.5], r: 2 },
  { name: '출입문', at: [0, -3.6], r: 1.2 },
];
// 원화와 대조할 시점: 원화마다 그린 위치·방향을 추정해 적는다. ref = 원화 절대 경로
export const VIEWS = [
  // { name: '입구에서 바 쪽', pos: [1.5, -3.5, 1.6], tgt: [-3, 1, 1], mm: 24, ref: 'H:/.../배경/Bar/배경_Bar1.png' },
];
// export const FLOORPLAN = 'H:/.../배경/평면도.png';   // 평면도가 있으면

export function buildEnv({ add, f, toGl }) {
  const col = (c) => `(${c.map(f).join(',')})`;
  const M = (n) => { const d = MATS[n]; return `mat("${n}", color=${col(d.c)}, roughness=${d.r}${d.m ? `, metallic=${d.m}` : ''})`; };
  const W = 10, D = 8, H = 3.2, T = 0.2;   // 방 크기와 벽 두께

  // 바닥·벽: 벽은 box에 cut으로 문·창 구멍
  add(`floor = box(${W}, ${D}, 0.1) | align_z0(-0.1) | ${M('floor')}`);
  add(`wall_n = box(${W}, ${T}, ${H}) | align_z0(0) | cut(box(4, 1, 1.8) | align_z0(0.9)) | move(0, ${D / 2}, 0) | ${M('wall')}`);
  add(`win_n = box(4, 0.03, 1.8) | align_z0(0.9) | move(0, ${D / 2}, 0) | ${M('glass')}`);
  add(`wall_s = box(${W}, ${T}, ${H}) | align_z0(0) | cut(box(1.6, 1, 2.3) | align_z0(-0.1)) | move(0, ${-D / 2}, 0) | ${M('wall')}`);
  add(`wall_w = box(${T}, ${D}, ${H}) | align_z0(0) | move(${-W / 2}, 0, 0) | ${M('wall')}`);
  add(`wall_e = box(${T}, ${D}, ${H}) | align_z0(0) | move(${W / 2}, 0, 0) | ${M('wall')}`);

  // 바 카운터(높이 1.05m)와 스툴: 같은 물건 여러 개는 반복문으로
  add(`bar = box(0.7, 4.2, 1.0) | align_z0(0) | move(-3.6, 0.5, 0) | ${M('counter')}`);
  add(`bar_top = box(0.8, 4.3, 0.05) | align_z0(1.0) | move(-3.6, 0.5, 0) | ${M('top')}`);
  for (let i = 0; i < 4; i++) {
    const y = -1.0 + i * 1.0;
    add(`stool${i} = cyl(0.2, 0.05, segs=24) | align_z0(0.72) | add(cyl(0.025, 0.72, segs=10) | align_z0(0)) | move(-2.9, ${f(y)}, 0) | ${M('metal')}`);
  }

  // 소파(앉는 높이 0.42m)와 낮은 테이블
  add(`sofa_seat = box(2.2, 0.85, 0.42) | align_z0(0) | move(3.2, -1.2, 0) | ${M('sofa')}`);
  add(`sofa_back = box(2.2, 0.2, 0.45) | align_z0(0.42) | move(3.2, -1.55, 0) | ${M('sofa')}`);
  add(`table = cyl(0.45, 0.04, segs=32) | align_z0(0.42) | add(cyl(0.06, 0.42, segs=12) | align_z0(0)) | move(3.2, 0, 0) | ${M('metal')}`);

  // 화분(모서리 장식)
  add(`pot = cyl(0.25, 0.5, segs=20) | align_z0(0) | move(4.4, 3.4, 0) | ${M('metal')}`);
  add(`plant = sphere(0.45) | scale(1, 1, 1.3) | move(4.4, 3.4, 1.0) | ${M('leaf')}`);

  // 천장 조명: 발광 재질 + 점광원
  const lights = [];
  for (const [x, y] of [[-3.2, -0.5], [-3.2, 1.5], [3, -0.5]]) {
    add(`lamp_${lights.length} = sphere(0.12) | move(${f(x)}, ${f(y)}, 2.6) | ${M('em_warm')}`);
    lights.push({ pos: toGl([x, y, 2.5]), color: [1, 0.75, 0.45], intensity: 1.8, range: 6 });
  }

  // look: FormFrame 렌더 설정(배경 하늘·조명·재질 셰이더). 실내 밤 예시
  return {
    look: {
      background: { top: [10, 12, 30], horizon: [40, 36, 60], bottom: [12, 10, 16], horizon_y: 0.45 },
      tonemap_mode: 'aces',
      exposure: 1.0,
      light_keys: [{ frame: 0, ambient: [0.16, 0.14, 0.14], key_dir: [0.3, -1, 0.4], key_color: [1, 0.85, 0.7], key_intensity: 0.5, fill_dir: [-0.5, -0.4, -0.6], fill_color: [0.6, 0.65, 1], fill_intensity: 0.25 }],
      material_overrides: Object.entries(MATS).filter(([, d]) => d.o).map(([n, d]) => ({ match: n, ...d.o })),
      point_lights: lights,
    },
  };
}
