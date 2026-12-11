// docx를 외부 패키지 없이 읽는다: 본문의 문단과 표를 문서 순서대로 돌려준다.
//   readDocx(path) → [{ type: 'p', text }, { type: 'table', rows: [[cell, ...], ...] }, ...]
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

function readZipEntry(buf, name) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('docx(zip) 형식이 아닙니다');
  let p = buf.readUInt32LE(eocd + 16);
  const count = buf.readUInt16LE(eocd + 10);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const fnLen = buf.readUInt16LE(p + 28), exLen = buf.readUInt16LE(p + 30), cmLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (buf.toString('utf8', p + 46, p + 46 + fnLen) === name) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    p += 46 + fnLen + exLen + cmLen;
  }
  throw new Error(`docx 안에 ${name}이 없습니다`);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = s => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e]);

// 문단 하나의 글자. 줄바꿈(w:br)은 \n, 탭은 공백.
function text(xml) {
  return (xml.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>|<w:br\/>|<w:tab\/>/g) || [])
    .map(t => t === '<w:br/>' ? '\n' : t === '<w:tab/>' ? ' ' : unescape(t.replace(/<[^>]+>/g, '')))
    .join('');
}

// 시작 위치에서 같은 태그의 짝이 맞는 끝을 찾는다(중첩 표 대응).
function matchEnd(xml, from, tag) {
  const re = new RegExp(`<${tag}[ >]|</${tag}>`, 'g');
  re.lastIndex = from; let depth = 0, m;
  while ((m = re.exec(xml))) {
    depth += m[0].startsWith('</') ? -1 : 1;
    if (!depth) return re.lastIndex;
  }
  return xml.length;
}

function table(xml) {
  const rows = [];
  for (const row of xml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []) {
    const cells = [];
    for (const c of row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []) {
      const paras = c.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
      const span = +(c.match(/<w:gridSpan w:val="(\d+)"/) || [0, 1])[1];
      const t = paras.map(text).join('\n').trim();
      cells.push(t);
      for (let k = 1; k < span; k++) cells.push(t);   // 가로 병합은 같은 값으로 채운다
    }
    rows.push(cells);
  }
  return rows;
}

export function readDocx(path) {
  const xml = readZipEntry(readFileSync(path), 'word/document.xml');
  const body = xml.slice(xml.indexOf('<w:body'));
  const out = [];
  const re = /<w:tbl>|<w:p[ >]/g;
  let m;
  while ((m = re.exec(body))) {
    if (m[0] === '<w:tbl>') {
      const end = matchEnd(body, m.index, 'w:tbl');
      out.push({ type: 'table', rows: table(body.slice(m.index, end)) });
      re.lastIndex = end;
    } else {
      const end = body.indexOf('</w:p>', m.index);
      if (end < 0) break;
      const t = text(body.slice(m.index, end)).trim();
      if (t) out.push({ type: 'p', text: t });
      re.lastIndex = end + 6;
    }
  }
  return out;
}
