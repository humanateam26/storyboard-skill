// 자료 목록: 데이터셋(하위 폴더까지 전부)의 콘티·캐릭터·배경·프랍을 정리하고, 한눈에 보는 시트를 만든다.
//
//   node assets.mjs <데이터셋 폴더> <작업 폴더>
//
// 만드는 것 (작업 폴더 안)
//   assets.json         자료 목록 — 인물(역할·이름·엑스트라 번호), 배경(구역별), 평면도·동선표, 프랍
//   sheets/cast.jpg     주연·조연 시트 모음        sheets/extras_<구분>.jpg  엑스트라 번호별 모음
//   sheets/backgrounds.jpg  배경 구역별 모음       sheets/props.jpg          프랍 모음
// 시트는 Claude가 연출 기준서를 쓸 때 보고, 작업자에게 보여 주는 용도다(원본은 데이터셋 그대로).
import { readdirSync, statSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, extname, basename } from 'node:path';
import { openBrowser, fileUrl } from './lib/browser.mjs';

const [root, work] = process.argv.slice(2);
if (!root || !work) { console.error('사용법: node assets.mjs <데이터셋 폴더> <작업 폴더>'); process.exit(2); }
if (!existsSync(root)) { console.error(`데이터셋 폴더가 없습니다: ${root}`); process.exit(1); }

const IMG = /\.(png|jpe?g|webp)$/i;
const natural = (a, b) => a.localeCompare(b, 'ko', { numeric: true });
const ls = d => existsSync(d) ? readdirSync(d).filter(f => !/^(thumbs\.db|desktop\.ini|\.ds_store)$/i.test(f) && !f.startsWith('~$')).sort(natural) : [];
const isDir = p => statSync(p).isDirectory();
const rel = p => relative(root, p).split('\\').join('/');
const stem = f => basename(f, extname(f));
const warn = [];

// 파일명 → 이름: "캐릭터_김지수(상자비율)_턴어라운드" → { name: 김지수, variant: 상자비율 }
function parseName(f, prefixes) {
  let s = stem(f);
  for (const p of prefixes) s = s.replace(new RegExp(`^${p}[_\\s-]*`), '');
  s = s.replace(/[_\s-]*(턴어라운드|turnaround|시트|sheet)$/i, '');
  const v = s.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return v ? { name: v[1].trim(), variant: v[2].trim() } : { name: s.trim() };
}

// 데이터셋 전체(하위 폴더까지)를 뒤져 분류한다. 경로 중 가장 위에 있는 분류 폴더 이름(콘티·캐릭터·배경·프랍)이 그 파일의 분류다.
//   예: 캐릭터/주연/김지수.png, S#01/프랍/액자.png, 자료/배경/병실/a.png. 분류 폴더 아래 첫 폴더가 그룹(인물 역할·배경 구역)이다.
const KINDS = [
  ['conti', /^콘티|conti/i], ['chars', /^캐릭터|character|^인물/i],
  ['bg', /^배경|background|^bg$/i], ['props', /^프랍|^소품|prop/i],
];
const SKIP_DIR = /^(\.|__MACOSX$|node_modules$)/;
function walk(dir, segs = [], out = []) {
  for (const f of ls(dir)) {
    const p = join(dir, f);
    if (isDir(p)) { if (!SKIP_DIR.test(f)) walk(p, [...segs, f], out); }
    else out.push({ segs, name: f, path: p });
  }
  return out;
}
const files = walk(root).map(x => {
  const i = x.segs.findIndex(s => KINDS.some(([, re]) => re.test(s)));
  const kind = i < 0 ? null : KINDS.find(([, re]) => re.test(x.segs[i]))[0];
  return { ...x, kind, folder: i < 0 ? null : x.segs.slice(0, i + 1).join('/'), rest: i < 0 ? x.segs : x.segs.slice(i + 1) };
});
// 분류별로 찾은 폴더들 (자료 목록에 남기고, 없는 분류는 확인 필요로)
const found = k => [...new Set(files.filter(x => x.kind === k).map(x => x.folder))];
const dirs = Object.fromEntries(KINDS.map(([k]) => [k, found(k).join(', ') || undefined]));
for (const [k, label] of [['conti', '콘티'], ['chars', '캐릭터'], ['bg', '배경'], ['props', '프랍']])
  if (!dirs[k]) warn.push(`${label} 폴더가 없음`);

// ── 인물 ────────────────────────────────────────────────
const characters = [];
for (const x of files.filter(x => x.kind === 'chars' && IMG.test(x.name))) {
  const g = x.rest[0] ?? '';
  const extra = /엑스트라|extra/i.test(g);
  const role = extra ? 'extra' : /주연|main|lead/i.test(g) ? 'main' : /조연|support/i.test(g) ? 'support' : (g || 'etc');
  const prefix = extra ? (/여|female|^w/i.test(g) ? 'W' : /남|male|^m/i.test(g) ? 'M' : 'E') : null;
  const n = parseName(x.name, ['캐릭터', 'character', 'char']);
  const c = { role, group: g || null, name: n.name, file: rel(x.path) };
  if (n.variant) c.variant = n.variant;
  if (extra) {
    const num = (n.name.match(/(\d+)\s*$/) || [])[1];
    if (num) c.id = `${prefix}${+num}`; else warn.push(`엑스트라 번호를 읽지 못함: ${x.name}`);
  }
  characters.push(c);
}
{
  const seen = new Map();
  for (const c of characters) {
    const k = c.id || `${c.name}|${c.variant || ''}`;
    if (seen.has(k)) warn.push(`같은 인물이 두 번: ${c.file} / ${seen.get(k)}`); else seen.set(k, c.file);
  }
}

// ── 배경 ────────────────────────────────────────────────
// 구역 폴더 안의 그림은 그 구역, 배경 폴더 바로 아래 그림은 배경 폴더 이름을 구역으로. 평면도·동선표는 어디에 있든 이름으로 찾는다.
const backgrounds = { areas: {}, plan: [], blocking: [], other: [] };
const isPlan = f => /평면|floor ?plan|layout|^plan/i.test(f);
const isBlocking = f => /동선|blocking/i.test(f);
for (const x of files.filter(x => IMG.test(x.name) && (x.kind === 'bg' || ((x.kind === null) && (isPlan(x.name) || isBlocking(x.name)))))) {
  const r = rel(x.path);
  if (isPlan(x.name)) backgrounds.plan.push(r);
  else if (isBlocking(x.name)) backgrounds.blocking.push(r);
  // 구역 폴더 없이 배경 폴더에 바로 둔 그림은 그 배경 폴더 이름을 구역으로 (한 장소뿐인 씬 폴더)
  else (backgrounds.areas[x.rest.length ? x.rest.join('/') : x.folder.split('/').pop()] ??= []).push(r);
}
if (!backgrounds.plan.length) warn.push('평면도가 없음 — 블록아웃 공간을 잡을 수 없음');
if (!backgrounds.blocking.length) warn.push('동선표가 없음 — 인물 이동은 콘티만 보고 잡게 됨');

// ── 프랍 ────────────────────────────────────────────────
const props = files.filter(x => x.kind === 'props' && IMG.test(x.name)).map(x => ({ name: parseName(x.name, ['프랍', 'prop', '소품']).name, file: rel(x.path) }));

// ── 콘티 문서 · 분류되지 않은 것 ─────────────────────────
const conti = files.filter(x => x.kind === 'conti' && !/^~\$/.test(x.name)).map(x => rel(x.path));
const loose = files.filter(x => x.kind === null && !(IMG.test(x.name) && (isPlan(x.name) || isBlocking(x.name))));
const other = [...new Map(loose.map(x => [x.segs.join('/') || '.', 0])).keys()].map(folder => ({ folder, files: loose.filter(x => (x.segs.join('/') || '.') === folder).length }));

const assets = { dataset: root, folders: dirs, characters, backgrounds, props, conti, other };
mkdirSync(work, { recursive: true });
writeFileSync(join(work, 'assets.json'), JSON.stringify(assets, null, 1), 'utf8');

// ── 시트 ────────────────────────────────────────────────
const sheetDir = join(work, 'sheets');
mkdirSync(sheetDir, { recursive: true });
const E = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function sheetHtml(items, cols, cell) {
  const cells = items.map(it => `<div class="c"><img src="${fileUrl(join(root, it.file))}"><b>${E(it.label)}</b></div>`).join('');
  return `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#fff;width:${cols * cell}px;display:grid;grid-template-columns:repeat(${cols},${cell}px);font:${Math.max(14, Math.round(cell / 22))}px/1.2 "Malgun Gothic",sans-serif}.c{position:relative;padding:3px;border:1px solid #ccc}img{width:100%;height:${Math.round(cell * 0.62)}px;object-fit:contain;display:block;background:#f4f4f4}b{position:absolute;left:3px;top:3px;background:#000;color:#fff;padding:3px 6px}</style>${cells}`;
}
const sheets = [];
const ROLE_ORDER = { main: 0, support: 1 };
const cast = characters.filter(c => c.role !== 'extra').sort((a, b) => (ROLE_ORDER[a.role] ?? 2) - (ROLE_ORDER[b.role] ?? 2));
if (cast.length) sheets.push(['cast', cast.map(c => ({ file: c.file, label: `${c.role === 'main' ? '주연' : c.role === 'support' ? '조연' : c.role} ${c.name}${c.variant ? ` (${c.variant})` : ''}` })), 3, 640]);
const extraGroups = [...new Set(characters.filter(c => c.role === 'extra').map(c => c.id?.[0] || 'E'))];
for (const g of extraGroups) {
  const list = characters.filter(c => c.role === 'extra' && (c.id?.[0] || 'E') === g).sort((a, b) => natural(a.id || '', b.id || ''));
  sheets.push([`extras_${g}`, list.map(c => ({ file: c.file, label: c.id || c.name })), 5, 420]);
}
const bgItems = Object.entries(backgrounds.areas).flatMap(([a, fs]) => fs.map(f => ({ file: f, label: `${a} · ${stem(f).replace(/^배경_/, '')}` })));
if (bgItems.length) sheets.push(['backgrounds', bgItems, 3, 640]);
if (props.length) sheets.push(['props', props.map(p => ({ file: p.file, label: p.name })), 4, 420]);

const b = await openBrowser();
try {
  for (const [name, items, cols, cell] of sheets) {
    const page = join(b.tmp, `${name}.html`);
    writeFileSync(page, sheetHtml(items, cols, cell), 'utf8');
    await b.goto(fileUrl(page), { width: cols * cell, height: 50 });   // 높이는 내용에 맞춰 찍힌다
    await b.shot(join(sheetDir, `${name}.jpg`), { format: 'jpeg', quality: 85, fullPage: true });
  }
} finally { await b.close(); }

// ── 요약 ────────────────────────────────────────────────
// 같은 인물의 다른 시트(예: 김지수(상자비율))는 한 명으로 센다
const people = r => [...new Map(characters.filter(c => c.role === r).map(c => [c.id || c.name, c])).keys()];
const count = r => people(r).length;
const named = r => people(r).map(n => { const v = characters.filter(c => c.role === r && c.name === n && c.variant).map(c => c.variant); return v.length ? `${n}(시트 ${v.length + 1}장: 기본·${v.join('·')})` : n; }).join(', ');
console.log(`데이터셋: ${root}`);
console.log(`인물: 주연 ${count('main')}, 조연 ${count('support')}, 엑스트라 ${count('extra')}${extraGroups.length ? ` (${extraGroups.map(g => `${g} ${characters.filter(c => c.id?.[0] === g).length}`).join(', ')})` : ''}`);
console.log(`  주연: ${named('main')}`);
console.log(`  조연: ${named('support')}`);
console.log(`배경: ${Object.entries(backgrounds.areas).map(([a, f]) => `${a} ${f.length}`).join(', ')} / 평면도 ${backgrounds.plan.length}, 동선표 ${backgrounds.blocking.length}`);
console.log(`프랍: ${props.map(p => p.name).join(', ') || '없음'}`);
if (other.length) console.log(`그 밖의 폴더: ${other.map(o => `${o.folder}(${o.files})`).join(', ')}`);
console.log(`시트: ${sheets.map(s => `sheets/${s[0]}.jpg`).join(', ')}`);
console.log(warn.length ? `확인 필요 ${warn.length}건:\n  - ${warn.join('\n  - ')}` : '확인 필요: 없음');
