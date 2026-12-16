// 시나리오 파일(docx·txt·md)을 줄 번호가 고정된 글자 파일로 바꾼다. 씬 나누기·콘티 작성이 줄 번호로 범위를 가리킨다.
//
//   node scenario.mjs <시나리오 파일> <작품/_scenario 폴더>
//
// 만드는 것: <폴더>/scenario.txt (문단 하나 = 한 줄, 표는 칸을 탭으로), <폴더>/scenario_lines.txt (앞에 줄 번호를 붙인 읽기용)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { readDocx } from './lib/docx.mjs';

const [fileArg, outArg] = process.argv.slice(2);
if (!fileArg || !outArg) { console.error('사용법: node scenario.mjs <시나리오 파일> <작품/_scenario 폴더>'); process.exit(2); }
const file = resolve(fileArg), out = resolve(outArg);
if (!existsSync(file)) { console.error(`시나리오 파일이 없습니다: ${file}`); process.exit(1); }
mkdirSync(out, { recursive: true });

let lines;
const ext = extname(file).toLowerCase();
if (ext === '.docx') {
  lines = [];
  for (const b of readDocx(file)) {
    if (b.type === 'p') lines.push(...String(b.text).split('\n'));
    else for (const row of b.rows) lines.push(row.map((c) => String(c).replace(/\s+/g, ' ').trim()).join('\t'));
  }
} else if (ext === '.txt' || ext === '.md') {
  lines = readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
} else {
  console.error(`읽을 수 없는 형식입니다: ${ext} (docx, txt, md만)`);
  process.exit(1);
}
lines = lines.map((l) => l.replace(/\s+$/, ''));
writeFileSync(join(out, 'scenario.txt'), lines.join('\n') + '\n', 'utf8');
writeFileSync(join(out, 'scenario_lines.txt'), lines.map((l, i) => `${String(i + 1).padStart(4)}  ${l}`).join('\n') + '\n', 'utf8');
const words = lines.join(' ').replace(/\s+/g, '').length;
console.log(`시나리오: ${lines.length}줄, 글자 ${words}자 → ${join(out, 'scenario.txt')}`);
