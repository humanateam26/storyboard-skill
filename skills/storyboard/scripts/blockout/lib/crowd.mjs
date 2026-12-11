// 군중: 씬의 CROWD 설정대로 사람을 놓고 forma 줄(crowd.glb용)과 개체 목록(crowd.json)을 만든다.
//
// CROWD 설정 (씬 scene.mjs)
//   seed, skip        난수 시작값과 건너뛸 횟수(예전 배치를 그대로 두려고 맞출 때)
//   templates         { m: {kind, H, build}, f: {...} } — 성별 템플릿
//   tones             { b: [r,g,b], w: [...] } — 의상 톤(드레스코드). 키 순서대로 템플릿을 만든다
//   pickKind(r)       난수 → 성별 키 (기본 r<0.5 ? 첫 키 : 둘째 키)
//   pickTone(r)       난수 → 톤 키
//   inside(x, y)      놓을 수 있는 곳인지(바깥 경계)
//   keepOut           [[x0,y0,x1,y1], ...] 비워 둘 곳(동선·카메라 진입로)
//   camClear          [{shot, a:[x,y], b:[x,y], r}] 카메라가 지나가는 선분 주변은 숨김(번호·배정은 유지)
//   place             순서대로: {scatter:[n,x0,y0,x1,y1], pose, minD} 또는 {at:[[x,y,a(,k)],...], z, pose, k, role}
//   defer(q), relocate(q, ctx)  나중에 자리를 다시 잡을 개체(예: 가구 안에 떨어진 손님) → [x,y,a] 또는 null
import { f, MAT } from './forma.mjs';
import { person } from './mannequin.mjs';

// 군중 ID 색: 128명 모두 다른 색. 채도 3단 × 색상 64/42/22개, 이웃 색 간격 ≈0.09.
// (예전 방식은 i와 i+64가 같은 색이라 ID 패스가 다른 사람으로 판정했다 — S38 그림콘티 문제 해결 기록 10번)
// 그림 단계의 ID 판정도 이 함수를 써야 한다.
export const ID_RINGS = [[1, 64], [0.65, 42], [0.35, 22]];
export function idColor(i) {
  let o = 0;
  for (const [s, n] of ID_RINGS) { if (i < o + n) return hsv((((i - o) * 29) % n) * (360 / n), s); o += n; }
  throw new Error('군중 ID 색은 128명까지입니다 — CROWD 인원을 줄이세요');
}
function hsv(h, s = 1) {
  const x = 1 - Math.abs(((h / 60) % 2) - 1);
  const [r, g, b] = h < 60 ? [1, x, 0] : h < 120 ? [x, 1, 0] : h < 180 ? [0, 1, x] : h < 240 ? [0, x, 1] : h < 300 ? [x, 0, 1] : [1, 0, x];
  return [r, g, b].map((v) => 1 - s + s * v);
}

// ID 패스용: crowd<i>_ 줄은 고유 색, 나머지는 검은 가림막
export const idify = (L) => L.join('\n').split('\n').map((ln) => {
  const m = ln.match(/^([A-Za-z]\w*) = /);
  if (!m) return ln;
  const c = m[1].match(/^crowd(\d+)_/);
  return c ? `${ln} | ${MAT(`id${c[1]}`, idColor(+c[1]), 1)}` : `${ln} | ${MAT('occ', [0, 0, 0], 1)}`;
});

export function buildCrowd(cfg, { SEAT_H } = {}) {
  let seed = cfg.seed ?? 1;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < (cfg.skip ?? 0); i++) rnd();
  const kinds = Object.keys(cfg.templates), tones = Object.keys(cfg.tones);
  const pickKind = cfg.pickKind ?? ((r) => (r < 0.5 ? kinds[0] : kinds[1]));
  const pickTone = cfg.pickTone ?? ((r) => tones[Math.min(tones.length - 1, Math.floor(r * tones.length))]);
  const inside = cfg.inside ?? (() => true);
  const keepOut = cfg.keepOut ?? [];
  const inKeep = (x, y) => keepOut.some(([a, b, c, d]) => x > a && x < c && y > b && y < d);
  const segDist = ([px, py], [ax, ay], [bx, by]) => {
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };

  const C = ['units("m")'];
  for (const k of kinds) for (const pose of ['stand', 'sit']) for (const tone of tones) {
    const key = `${k}${pose[1]}${tone}`;
    C.push(person(`tpl_${key}`, { ...cfg.templates[k], color: [0, 0, 0] }, pose, { name: `crowd_${tone}`, c: cfg.tones[tone] }, '', false, SEAT_H));
    // 군중 머리는 저해상도(렌더러 정점 한도)
    C.push(`_tpl_${key}_head = _tpl_${key}_head | decimate(ratio=0.3)`, `_tpl_${key}_hair = _tpl_${key}_hair | decimate(ratio=0.3)`);
  }

  const people = [], placed = [], later = [];
  let n = 0, role = 'guest';
  const emit = (i, key, x, y, z, a) => {
    const xf = ` | rot(0,0,${f(-a)}) | move(${f(x)}, ${f(y)}, ${f(z)})`;
    for (const part of ['body', 'head', 'face', 'hair']) C.push(`crowd${i}_${part} = _tpl_${key}_${part}${xf}`);
  };
  function one(x, y, z, pose, a, k) {
    k = k || pickKind(rnd());
    const tone = pickTone(rnd());
    const key = `${k}${pose[1]}${tone}`;
    const q = { i: n, x: +x.toFixed(3), y: +y.toFixed(3), z, pose, a: +(+a).toFixed(1), k, tone, role };
    const clear = (cfg.camClear ?? []).find((c) => segDist([x, y], c.a, c.b) < c.r);
    if (clear) q.hidden = clear.shot;
    people.push(q);
    if (!clear) {
      if (cfg.defer?.({ ...q, x, y })) later.push([q, key]);   // 판정은 반올림 전 좌표로
      else emit(n, key, x, y, z, a);
    }
    n++;
  }
  function scatter(cnt, x0, y0, x1, y1, pose, minD = 0.75) {
    let tries = 0, made = 0;
    while (made < cnt && tries < cnt * 60) {
      tries++;
      const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
      if (!inside(x, y) || inKeep(x, y)) continue;
      if (placed.some(([px, py]) => Math.hypot(px - x, py - y) < minD)) continue;
      placed.push([x, y]);
      one(x, y, 0, pose, rnd() * 360);
      made++;
    }
  }
  for (const p of cfg.place) {
    role = p.role ?? 'guest';
    if (p.scatter) scatter(...p.scatter, p.pose ?? 'stand', p.minD);
    else for (const [x, y, a, k] of p.at) one(x, y, p.z ?? 0, p.pose ?? 'stand', a, k ?? p.k);
  }
  for (const [q, key] of later) {
    const r = cfg.relocate?.(q, { people, inKeep, inside });
    if (r) { q.x = +r[0].toFixed(3); q.y = +r[1].toFixed(3); q.a = +r[2].toFixed(1); }
    emit(q.i, key, q.x, q.y, q.z, q.a);
  }
  return { lines: C, people, relocated: later.length };
}
