// 보드: cuts.json + scene.json + frames.json → HTML 보드 · PDF · 한눈에 보기(JPEG)
//
//   node board.mjs <작업 폴더>
//
// 작업 폴더
//   cuts.json    { scene, parts: [{range, title}], cuts: [{cut, part, in, out, dur, moving, camera, dof, perf}] }
//   scene.json   (없어도 됨) { title, notes: {숏: "메모"}, arrows: {숏: "left"|"right"|"up"|"down"|"in"|"out"|"arc"|"none"}, print_col: "46%" }
//   frames.json  채택 그림 목록 [{cut, kind: "start"|"end", v, file}] — 같은 숏·종류는 뒤에 온 것이 최신. 그림은 frames/ 안
// 만드는 것: board/<씬>_storyboard.html, board/<씬>_storyboard.pdf, board/<씬>_overview.jpg, board/img/*.jpg
// --blockout: 그림 대신 블록아웃 렌더(blockout/out/stills/<숏>_a·_b.png)로 → board/<씬>_blockout.html·pdf, <씬>_blockout_overview.jpg
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, readdirSync, unlinkSync } from 'node:fs';
import { join, parse } from 'node:path';
import { openBrowser, resizeImages, fileUrl } from './lib/browser.mjs';
import { plain, has } from './lib/plain.mjs';

const work = process.argv[2];
const BLOCKOUT = process.argv.includes('--blockout');
if (!work) { console.error('사용법: node board.mjs <작업 폴더> [--blockout]'); process.exit(2); }
const J = (f, d) => existsSync(join(work, f)) ? JSON.parse(readFileSync(join(work, f), 'utf8')) : d;
const cutsDoc = J('cuts.json');
if (!cutsDoc) { console.error('cuts.json이 없습니다 — 먼저 콘티 합본(conti.mjs)을 실행하세요'); process.exit(1); }
const sc = J('scene.json', {});
// 그림 폴더: 채택 그림(frames/) 또는 블록아웃 렌더
const FR = BLOCKOUT ? join(work, 'blockout', 'out', 'stills') : join(work, 'frames');
const FR_REL = BLOCKOUT ? '../blockout/out/stills' : '../frames';
const manifest = BLOCKOUT
  ? cutsDoc.cuts.flatMap(c => [['start', 'a'], ['end', 'b']].filter(([, t]) => existsSync(join(FR, `${c.cut}_${t}.png`))).map(([kind, t]) => ({ cut: c.cut, kind, file: `${c.cut}_${t}.png` })))
  : J('frames.json', []);
const NAME = BLOCKOUT ? 'blockout' : 'storyboard';
const cuts = cutsDoc.cuts, sceneId = cutsDoc.scene || sc.scene || 'SCENE';
const title = (plain(sc.title || cutsDoc.title) || sceneId) + (BLOCKOUT ? ' · 블록아웃' : '');

const IMG_REL = BLOCKOUT ? 'img_blockout' : 'img';
const out = join(work, 'board'), imgDir = join(out, IMG_REL);
mkdirSync(imgDir, { recursive: true });

// 숏별 최신 채택 그림
const frames = {};
for (const m of manifest) (frames[m.cut] ??= {})[m.kind] = m;
const warn = [];
const known = new Set(cuts.map(c => c.cut));
for (const c of Object.keys(frames)) if (!known.has(c)) warn.push(`${c}: 그림은 있지만 cuts.json에 없는 숏`);
const noPic = [];
for (const c of cuts) {
  if (!frames[c.cut]?.start) noPic.push(c.cut);
  for (const k of ['start', 'end']) {
    const f = frames[c.cut]?.[k];
    if (f && !existsSync(join(FR, f.file))) { warn.push(`${c.cut}: ${f.file} 파일이 없음`); delete frames[c.cut][k]; }
  }
}

if (noPic.length) warn.unshift(noPic.length === cuts.length ? `그림 없음: 전체 ${cuts.length}숏 (글 보드)` : `시작 그림 없는 숏 ${noPic.length}개: ${noPic.join(', ')}`);

// 보드용 축소 이미지 (원본보다 오래됐거나 없을 때만 다시 만든다)
const THUMB_W = 1200;
const thumb = f => join(imgDir, parse(f.file).name + '.jpg');
const jobs = [];
for (const c of cuts) for (const k of ['start', 'end']) {
  const f = frames[c.cut]?.[k]; if (!f) continue;
  const src = join(FR, f.file), dst = thumb(f);
  if (!existsSync(dst) || statSync(dst).mtimeMs < statSync(src).mtimeMs) jobs.push({ src, out: dst, width: THUMB_W });
}
// 더 이상 쓰지 않는 축소 이미지 정리
const used = new Set(cuts.flatMap(c => ['start', 'end'].map(k => frames[c.cut]?.[k]).filter(Boolean).map(f => parse(thumb(f)).base)));
for (const f of readdirSync(imgDir)) if (!used.has(f)) unlinkSync(join(imgDir, f));

// ── 카메라 무빙 화살표 ─────────────────────────────────────────────
const A = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#ah)"/>`;
function arrowKind(move) {
  const m = (move || '').toLowerCase();
  if (!m || /static|locked/.test(m)) return 'none';
  if (/push|dolly[- ]?in|forward|fly-?in|zoom[- ]?in/.test(m)) return 'in';
  if (/pull|dolly[- ]?out|zoom[- ]?out|back ?track/.test(m)) return 'out';
  if (/tilt[- ]?up|crane|boom[- ]?up|rise/.test(m)) return 'up';
  if (/tilt[- ]?down|descend|boom[- ]?down/.test(m)) return m.includes('arc') ? 'arc' : 'down';
  if (/arc|orbit/.test(m)) return 'arc';
  if (/pan|track|follow|truck|lateral|reveal/.test(m)) return 'right';
  return 'none';
}
function overlay(kind) {
  const W = 235, H = 100;
  const a = {
    in: [A(8, 8, 34, 20), A(W - 8, 8, W - 34, 20), A(8, H - 8, 34, H - 20), A(W - 8, H - 8, W - 34, H - 20)],
    out: [A(34, 20, 8, 8), A(W - 34, 20, W - 8, 8), A(34, H - 20, 8, H - 8), A(W - 34, H - 20, W - 8, H - 8)],
    up: [A(W / 2, H - 12, W / 2, 16)], down: [A(W / 2, 16, W / 2, H - 12)],
    arc: [`<path d="M50 88 Q117 104 185 88" fill="none" marker-end="url(#ah)"/>`],
    right: [A(70, 90, 165, 90)], left: [A(165, 90, 70, 90)],
  }[kind];
  return a ? `<svg class="ov" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${a.join('')}</svg>` : '';
}

// ── HTML ─────────────────────────────────────────────────────────
const E = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const partTitle = Object.fromEntries((cutsDoc.parts || []).map(p => [p.range, p.title]));
const totalSec = cuts.reduce((a, c) => a + (Number(c.dur) || 0), 0);
const mmss = s => `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초`;
const cards = [], nav = [];
let lastPart = null;
for (const c of cuts) {
  if (c.part !== lastPart) {
    lastPart = c.part;
    const t = [has(c.part) && `CUT ${c.part}`, plain(partTitle[c.part])].filter(Boolean).join(' ');
    if (t) { cards.push(`<h2 id="p${E(c.cut)}">${E(t)}</h2>`); nav.push(`<a href="#p${E(c.cut)}">${E(t)}</a>`); }
  }
  const f = frames[c.cut] || {};
  const kind = sc.arrows?.[c.cut] ?? arrowKind(c.camera?.move);
  const fig = (k, label, ov) => {
    const fr = f[k]; if (!fr) return '';
    return `<figure><a href="${FR_REL}/${E(fr.file)}" target="_blank"><img src="${IMG_REL}/${E(parse(thumb(fr)).base)}" alt="${E(c.cut)}${label && ' ' + label}"></a>${ov}${label ? `<b>${label}</b>` : ''}</figure>`;
  };
  let pic;
  if (f.start && f.end) pic = `<div class="pic seq">${fig('start', '시작', '')}<div class="side">${fig('end', '끝', '')}</div></div>`;
  else if (f.start) pic = `<div class="pic">${fig('start', '', overlay(kind))}</div>`;
  else pic = `<div class="pic"><div class="no">그림 없음</div></div>`;
  // 빈 칸은 이름까지 통째로 뺀다
  const cam = [c.camera?.size, c.camera?.mm && `${c.camera.mm}mm`].filter(Boolean).join(' ');
  const lens = [plain(cam), plain(c.dof?.f)].filter(has).join(' · ');
  const time = [c.in, c.out].filter(has).join(' – ');
  const move = plain(c.camera?.move);
  const focusOn = plain(c.dof?.focus);
  const depth = [plain(c.dof?.depth), plain(c.dof?.note)].filter(has).join(' — ');
  const focus = [depth, plain(c.dof?.move)].filter(has).join(' · ');
  const rows = [
    ['구도', E(plain(c.camera?.desc))], ['연기', E(plain(c.perf?.act))], ['대사', E(c.perf?.line)], // 대사는 그대로: (추정)은 검수할 표시다
    ['초점', [has(focusOn) && `<b>${E(focusOn)}</b>`, E(focus)].filter(Boolean).join(' — ')],
    ['음악', E(plain(c.perf?.cue))],
  ].filter(([, v]) => has(v)).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const note = plain(sc.notes?.[c.cut]);
  cards.push(`<article id="c${E(c.cut)}">${pic}<div class="tx">
<header><strong>${E(c.cut)}</strong>${time ? `<span>${E(time)}</span>` : ''}${Number(c.dur) > 0 ? `<span>${Number(c.dur).toFixed(1)}초</span>` : ''}${lens ? `<em>${E(lens)}</em>` : ''}${has(move) ? `<em>${E(move)}</em>` : ''}</header>
<dl>${rows}</dl>${has(note) ? `<p class="note">${E(note)}</p>` : ''}</div></article>`);
}

const printCol = sc.print_col || '46%';
const css = `*{box-sizing:border-box}body{margin:0;background:#f3f3f1;color:#1c1c1c;font:13px/1.45 "Malgun Gothic","Apple SD Gothic Neo",sans-serif}
.top{position:sticky;top:0;z-index:5;background:#1c1c1c;color:#fff;padding:10px 20px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}.top h1{font-size:15px;margin:0 auto 0 0}.top a,.top label{color:#ddd;font-size:12px;text-decoration:none;cursor:pointer}
main{max-width:1500px;margin:auto;padding:8px 20px 60px}h2{font-size:16px;margin:26px 0 8px;border-bottom:2px solid #1c1c1c;padding-bottom:4px}
article{display:grid;grid-template-columns:minmax(0,55%) 1fr;gap:16px;background:#fff;border:1px solid #d6d6d2;padding:12px;margin-bottom:10px;break-inside:avoid;scroll-margin-top:60px}
.seq{display:grid;grid-template-columns:2fr 1fr;gap:6px;align-items:start}.side{display:flex;flex-direction:column}figure{margin:0 0 6px;position:relative;line-height:0}figure img{width:100%;border:2px solid #1c1c1c}figure>b{position:absolute;left:8px;top:8px;background:#1c1c1c;color:#fff;font-size:11px;line-height:1;padding:4px 6px}
.ov{position:absolute;inset:2px;width:calc(100% - 4px);height:calc(100% - 4px);pointer-events:none;stroke:#e0301e;stroke-width:1.6}.noov .ov{display:none}.no{aspect-ratio:21/9;background:#ddd;display:grid;place-items:center;color:#777}
header{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;border-bottom:1px solid #ddd;padding-bottom:6px;margin-bottom:8px;font-variant-numeric:tabular-nums}header strong{font-size:24px;line-height:1}header em{font-style:normal;background:#eee;padding:1px 7px}
dl{margin:0;display:grid;grid-template-columns:42px 1fr;gap:3px 8px}dt{color:#777}dd{margin:0}
.note{margin:8px 0 0;padding:4px 8px;background:#fff3cf}footer{color:#777;font-size:11px;margin-top:20px}
@media(max-width:850px){article{grid-template-columns:1fr}}
@page{size:A4 landscape;margin:8mm}@media print{body{background:#fff;font-size:9.5px}.top{position:static;background:none;color:#000;padding:0}.top a,.top label{display:none}main{padding:0;max-width:none}h2{margin:4px 0;font-size:12px;break-after:avoid}article{padding:5px;margin-bottom:5px;grid-template-columns:${printCol} 1fr}header strong{font-size:17px}header{margin-bottom:4px;padding-bottom:3px}figure img{border-width:1px}.side figure{margin-bottom:3px}footer{display:none}}`;
const htmlPath = join(out, `${sceneId}_${NAME}.html`);
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${E(sceneId)} 스토리보드</title><style>${css}</style>
<svg width="0" height="0" style="position:absolute"><defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#e0301e" stroke="none"/></marker></defs></svg>
<div class="top"><h1>${E(title)} · ${cuts.length}숏 · ${mmss(totalSec)}</h1>${nav.join('')}<label><input type="checkbox" checked onchange="document.body.classList.toggle('noov',!this.checked)"> 카메라 화살표</label><a href="javascript:print()">인쇄</a></div>
<main>${cards.join('\n')}<footer>만든 때 ${new Date().toLocaleString('ko-KR')}</footer></main></html>`;
writeFileSync(htmlPath, html, 'utf8');

// 한눈에 보기: 시작 그림 격자
const COLS = 3, CELL = 640;
const ovPath = join(out, `${sceneId}_${NAME === 'blockout' ? 'blockout_' : ''}overview.html`);
const cells = cuts.map(c => {
  const f = frames[c.cut]?.start;
  return `<div class="c">${f ? `<img src="${IMG_REL}/${E(parse(thumb(f)).base)}">` : '<div class="no"></div>'}<b>${E(c.cut)}</b></div>`;
}).join('');
writeFileSync(ovPath, `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#fff;width:${COLS * CELL}px;display:grid;grid-template-columns:repeat(${COLS},${CELL}px);font:22px/1 "Malgun Gothic",sans-serif}.c{position:relative;padding:2px;line-height:0}img,.no{width:100%;aspect-ratio:21/9;object-fit:cover;display:block}.no{background:#ddd}b{position:absolute;left:2px;top:2px;background:#000;color:#fff;padding:5px 7px;line-height:1}</style>${cells}`, 'utf8');

const b = await openBrowser();
try {
  if (jobs.length) await resizeImages(b, jobs);
  await b.goto(fileUrl(htmlPath), { width: 1400, height: 900 });
  await b.pdf(join(out, `${sceneId}_${NAME}.pdf`));
  await b.goto(fileUrl(ovPath), { width: COLS * CELL, height: 600 });
  await b.shot(join(out, `${sceneId}_${NAME === 'blockout' ? 'blockout_' : ''}overview.jpg`), { format: 'jpeg', quality: 86, fullPage: true });
} finally { await b.close(); }
unlinkSync(ovPath);

console.log(`보드 완료: ${out}`);
console.log(`  ${sceneId}_${NAME}.html · ${sceneId}_${NAME}.pdf · ${sceneId}_${NAME === 'blockout' ? 'blockout_' : ''}overview.jpg`);
console.log(`  ${cuts.length}숏, 그림 있는 숏 ${cuts.filter(c => frames[c.cut]?.start).length}개, 축소 이미지 새로 만든 것 ${jobs.length}개`);
console.log(warn.length ? `확인 필요 ${warn.length}건:\n  - ${warn.join('\n  - ')}` : '누락 없음');
