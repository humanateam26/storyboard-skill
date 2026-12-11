// forma(모델링 스크립트) → GLB. 숫자·재질 문자열 도우미와 투명 재질 패치.
import { writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const f = (n) => (Math.round(n * 1000) / 1000).toString();
export const col = (c) => `(${c.map(f).join(',')})`;
export const MAT = (name, c, rough = 0.7) => `mat("${name}", color=${col(c)}, roughness=${rough})`;
// 평면 좌표(x=동, y=북, z=위) → glTF(x, z, -y)
export const toGl = ([x, y, z]) => [x, z, -y].map((v) => Math.round(v * 1000) / 1000);

// forma는 알파를 못 넣으므로 GLB 재질에 baseColor 알파 + BLEND를 직접 쓴다. alpha: { 재질이름: 불투명도 }
export function alphaPatch(file, alpha) {
  const b = readFileSync(file);
  const jl = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
  let hit = false;
  for (const m of j.materials || []) {
    const a = alpha[m.name];
    if (a === undefined) continue;
    const pbr = (m.pbrMetallicRoughness ||= {});
    const c = pbr.baseColorFactor || [1, 1, 1, 1];
    pbr.baseColorFactor = [c[0], c[1], c[2], a];
    m.alphaMode = 'BLEND';
    m.doubleSided = true;
    hit = true;
  }
  if (!hit) return;
  let js = Buffer.from(JSON.stringify(j), 'utf8');
  const pad = (4 - (js.length % 4)) % 4;
  js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const rest = b.subarray(20 + jl);
  const head = Buffer.alloc(20);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + js.length + rest.length, 8);
  head.writeUInt32LE(js.length, 12); head.write('JSON', 16);
  writeFileSync(file, Buffer.concat([head, js, rest]));
}

// forma(name, src, strict): <out>/<name>.forma를 쓰고 <out>/<name>.glb를 만든다.
// strict=false는 매니폴드 검사를 끈다(장식이 많은 배경용).
export function formaRunner(exe, outDir, alpha = {}, log = console.log) {
  return function forma(name, src, strict = true) {
    const file = join(outDir, `${name}.forma`);
    writeFileSync(file, src);
    const out = execFileSync(exe, ['eval', '--scene', ...(strict ? [] : ['--no-strict']), '--out', join(outDir, `${name}.glb`), file], { encoding: 'utf8', maxBuffer: 64 << 20 });
    alphaPatch(join(outDir, `${name}.glb`), alpha);
    log(`${name}.glb  parts=${(out.match(/^- /gm) || []).length}`);
  };
}
