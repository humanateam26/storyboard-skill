// FormFrame · forma 실행 파일 준비.
// 팀 포크(humanateam26/FormFrame)의 v0.2.0 릴리스에서 받아 사용자 폴더(~/.storyboard/tools/formframe-v0.2.0/)에 두고,
// SHA-256이 맞을 때만 쓴다. STORYBOARD_TOOLS 환경 변수로 다른 폴더를 지정할 수 있다.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const FF_VERSION = 'v0.2.0';
const REPO = 'https://github.com/humanateam26/FormFrame';
const FILES = [
  { key: 'formframe', name: 'formframe.exe', url: `${REPO}/releases/download/${FF_VERSION}/formframe-${FF_VERSION}-windows-x64.exe`,
    sha: 'c63d888fdddfe01587552cbf4de4d7267e17aef97afc395587493035eaf5e24d' },
  { key: 'forma', name: 'forma.exe', url: `${REPO}/raw/${FF_VERSION}/tools/forma/forma.exe`,
    sha: '85ca59ffefdc0a7803b0b982471df5880f6048958c66a78e8b38d93ac8003ca5' },
  { key: 'license', name: 'LICENSE-FormFrame-v0.2.0-MIT.txt', url: `${REPO}/releases/download/${FF_VERSION}/LICENSE-v0.2.0-MIT.txt` },
  { key: 'forma_license', name: 'LICENSE-forma.txt', url: `${REPO}/raw/${FF_VERSION}/tools/forma/LICENSE` },
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const toolsDir = () => process.env.STORYBOARD_TOOLS || join(homedir(), '.storyboard', 'tools', `formframe-${FF_VERSION}`);

// 있으면 확인만, 없거나 깨졌으면 받는다. { formframe, forma } 경로를 돌려준다.
export async function ensureTools({ log = console.log } = {}) {
  if (process.platform !== 'win32') throw new Error('블록아웃 도구(FormFrame)는 지금 윈도우용만 있습니다.');
  const dir = toolsDir();
  mkdirSync(dir, { recursive: true });
  const out = {};
  for (const f of FILES) {
    const p = join(dir, f.name);
    out[f.key] = p;
    if (existsSync(p) && (!f.sha || sha256(readFileSync(p)) === f.sha)) continue;
    log(`받는 중: ${f.name}`);
    const res = await fetch(f.url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`${f.name}을 받지 못했습니다 (${res.status}) — 인터넷 연결이나 ${REPO} 접근을 확인하세요.`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (f.sha && sha256(buf) !== f.sha) throw new Error(`${f.name}의 SHA-256이 맞지 않습니다 — 받은 파일을 쓰지 않습니다.`);
    writeFileSync(p + '.part', buf);
    renameSync(p + '.part', p);
  }
  return out;
}
