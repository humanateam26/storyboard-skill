// 설치된 Edge/Chrome을 헤드리스로 띄워 DevTools 프로토콜로 부린다. 외부 패키지 없음(Node 22+ 내장 WebSocket).
// PDF 인쇄, 페이지·영역 스크린샷(JPEG/PNG), 이미지 축소에 쓴다.
//
//   const b = await openBrowser();
//   await b.goto(fileUrl, { width, height });
//   await b.pdf(outPath);  await b.shot(outPath, { format: 'jpeg', quality: 86, fullPage: true });
//   await b.close();
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CANDIDATES = [
  process.env.STORYBOARD_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge',
].filter(Boolean);

export function findBrowser() {
  return CANDIDATES.find(p => existsSync(p)) || null;
}

export const fileUrl = p => pathToFileURL(p).href;

export async function openBrowser() {
  const exe = findBrowser();
  if (!exe) throw new Error('Edge나 Chrome을 찾지 못했습니다. PDF·이미지 작업에 둘 중 하나가 필요합니다.');
  const profile = mkdtempSync(join(tmpdir(), 'sb-browser-'));
  const proc = spawn(exe, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--allow-file-access-from-files', '--hide-scrollbars', '--force-color-profile=srgb',
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  // 브라우저가 쓰는 DevToolsActivePort 파일로 포트를 찾는다. Edge 실행 파일이 실제 브라우저를 새 프로세스로 넘기고
  // 바로 끝나는 경우가 있어서(업데이트 뒤 등) 실행한 프로세스의 출력·종료에 기대지 않는다.
  let exited = null;
  proc.on('exit', c => { exited = c; });
  proc.stderr.on('data', () => {});
  const portFile = join(profile, 'DevToolsActivePort');
  let port = null, browserPath = null;
  for (const t0 = Date.now(); Date.now() - t0 < 30000;) {
    if (existsSync(portFile)) {
      const [p, path] = readFileSync(portFile, 'utf8').split(/\r?\n/);
      if (+p) { port = +p; browserPath = path; break; }
    }
    await new Promise(r => setTimeout(r, 100));
  }
  if (!port) { try { proc.kill(); } catch {} throw new Error(`브라우저가 응답하지 않습니다(시간 초과${exited !== null ? `, 실행 파일 종료 코드 ${exited}` : ''})`); }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(t => t.type === 'page');
  const wsBrowser = `ws://127.0.0.1:${port}${browserPath}`;

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('DevTools 연결 실패')); });
  let id = 0; const pending = new Map(), waiters = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method) {
      for (const w of [...waiters]) if (w.method === msg.method) { waiters.splice(waiters.indexOf(w), 1); w.res(msg.params); }
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
  });
  const once = method => new Promise(res => waiters.push({ method, res }));
  await send('Page.enable');

  const api = {
    send, tmp: profile,
    async goto(url, { width = 1280, height = 800 } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const loaded = once('Page.loadEventFired');
      await send('Page.navigate', { url });
      await loaded;
      // 이미지가 모두 디코드될 때까지
      await send('Runtime.evaluate', { expression: 'Promise.all([...document.images].map(i => i.decode().catch(() => {})))', awaitPromise: true });
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || '페이지 스크립트 오류');
      return r.result.value;
    },
    async shot(out, { format = 'jpeg', quality = 86, fullPage = false, clip } = {}) {
      const p = { format, captureBeyondViewport: fullPage };
      if (format === 'jpeg') p.quality = quality;
      if (fullPage && !clip) {
        const { cssContentSize: s } = await send('Page.getLayoutMetrics');
        p.clip = { x: 0, y: 0, width: Math.ceil(s.width), height: Math.ceil(s.height), scale: 1 };
      } else if (clip) p.clip = { scale: 1, ...clip };
      const { data } = await send('Page.captureScreenshot', p);
      writeFileSync(out, Buffer.from(data, 'base64'));
    },
    async pdf(out, opts = {}) {
      const { data } = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false, ...opts });
      writeFileSync(out, Buffer.from(data, 'base64'));
    },
    async close() {
      try { ws.close(); } catch {}
      // 브라우저 전체를 DevTools로 닫는다(실행 파일이 넘긴 프로세스까지)
      await new Promise(res => {
        try {
          const bw = new WebSocket(wsBrowser);
          bw.onopen = () => bw.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
          bw.onclose = bw.onerror = res;
        } catch { res(); }
        setTimeout(res, 3000);
      });
      if (exited === null) try { proc.kill(); } catch {}
      // 프로필 폴더는 브라우저가 완전히 끝나야 지워진다
      for (let i = 0; i < 20; i++) {
        try { rmSync(profile, { recursive: true, force: true }); break; } catch { await new Promise(r => setTimeout(r, 250)); }
      }
    },
  };
  return api;
}

// 이미지 파일을 지정 폭으로 줄여 JPEG로 저장한다(비율 유지).
export async function resizeImages(b, jobs, { quality = 86 } = {}) {
  const page = join(b.tmp, 'resize.html');
  for (const { src, out, width } of jobs) {
    // file:// 이미지는 file:// 페이지에서만 읽힌다
    writeFileSync(page, `<!doctype html><style>html,body{margin:0;background:#fff}img{display:block;width:${width}px}</style><img src="${fileUrl(src)}">`, 'utf8');
    await b.goto(fileUrl(page) + `?${Math.random()}`, { width, height: 100 });
    const h = await b.eval('document.images[0].getBoundingClientRect().height');
    if (!h) throw new Error(`이미지를 읽지 못했습니다: ${src}`);
    await b.send('Emulation.setDeviceMetricsOverride', { width, height: Math.round(h), deviceScaleFactor: 1, mobile: false });
    await b.shot(out, { format: 'jpeg', quality, clip: { x: 0, y: 0, width, height: Math.round(h) } });
  }
}
