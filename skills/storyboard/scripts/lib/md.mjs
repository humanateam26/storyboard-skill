// 마크다운 콘티 읽기: docx.mjs와 같은 블록으로 돌려준다.
//   readMd(path) → [{ type: 'p', text }, { type: 'table', rows: [[cell, ...], ...] }, ...]
// 표는 | 로 시작하는 줄들(구분선 |---| 은 뺀다), 나머지 줄은 문단. 제목 #, 인용 >, 목록 -·*, 굵게 ** 표시는 벗긴다.
import { readFileSync } from 'node:fs';

const strip = (s) =>
  s
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .trim();
const cells = (line) => {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => strip(c.replace(/\\\|/g, '|')).replace(/<br\s*\/?>/gi, '\n'));
};
const isRule = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function readMd(path) {
  const lines = readFileSync(path, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|/.test(line)) {
      const rows = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) if (!isRule(lines[i])) rows.push(cells(lines[i]));
      i--;
      if (rows.length) out.push({ type: 'table', rows });
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
    const t = strip(line);
    if (t) out.push({ type: 'p', text: t });
  }
  return out;
}
