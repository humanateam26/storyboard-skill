// 제작진에게 주는 글에서 작업용 기호를 뺀다. 인쇄·화면용이고 cuts.json은 그대로 둔다.
// 연기 강도 P0~P5(conti-writing.md의 perf.level)는 말로 바꾸고, P0은 덧붙일 말이 없어 지운다.
const LEVEL = ['', '아주 살짝', '은은하게', '눈에 띄게', '강하게', '폭발하듯'];

// "예의 바른 미소 P2" → "예의 바른 미소 (은은하게)", "(추정…)" "(검수…)" 괄호는 지운다
export const plain = text => String(text ?? '')
  .replace(/\s*[(（](?:추정|검수)[^()（）]*[)）]/g, '')
  .replace(/\s*(?<![A-Za-z0-9])P([0-5])(?![A-Za-z0-9])/g, (_m, n) => (LEVEL[n] ? ` (${LEVEL[n]})` : ''))
  .replace(/ {2,}/g, ' ')
  .trim();

// 적을 것이 있는 칸인지: 빈칸, "—", "-", "없음"은 없는 것으로 본다
export const has = text => !/^\s*(?:[—–-]|\(?없음\)?)?\s*$/.test(String(text ?? ''));
