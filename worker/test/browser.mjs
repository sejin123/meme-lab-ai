// Optional real-browser check for Canvas JPEG metadata, request consent, and repeat-click suppression.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { validateRequest } from '../src/validation.js';
const candidates = [
  process.env.BROWSER_EXECUTABLE,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);
let executable;
for (const name of candidates) {
  try {
    await access(name);
    executable = name;
    break;
  } catch {}
}
if (!executable) throw new Error('Set BROWSER_EXECUTABLE to a local Chrome or Edge executable.');
const profile = await mkdtemp(join(tmpdir(), 'meme-ai-browser-'));
const seen = [];
let base, resolveDone, timer, child;
const done = new Promise((resolve) => {
  resolveDone = resolve;
});
const page = `<!doctype html><meta charset="utf-8"><title>MEME LAB AI local QA</title><script type="module">
import {generateMemes} from './ai-client.js';
let error='';
try {
  const c=document.createElement('canvas');c.width=2048;c.height=600;
  const ctx=c.getContext('2d');ctx.fillStyle='#FFDC41';ctx.fillRect(0,0,c.width,c.height);
  const png=c.toDataURL('image/png');
  const status=async promise=>{try{await promise;return 'success'}catch(e){return e.status||e.name}};
  if(await status(generateMemes({text:'동의 거부',image:png,consent:false}))!==400) throw Error('consent');
  const a=generateMemes({text:'',image:png,consent:true});
  const duplicate=await status(generateMemes({text:'중복',consent:true}));
  if(duplicate!==429 || await status(a)!==429) throw Error('first upload or repeat');
  if(await status(generateMemes({text:'문구만',consent:true}))!==429) throw Error('text');
  if(await status(generateMemes({text:'둘 다',image:png,consent:true}))!==429) throw Error('combined');
  const controller=new AbortController();controller.abort();
  if(await status(generateMemes({text:'취소',consent:true},{signal:controller.signal}))!=='AbortError') throw Error('cancel');
} catch(e){error=e.message;}
await fetch('/finished',{method:'POST',body:JSON.stringify({error})});
</script>`;
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(page);
      return;
    }
    if (req.url === '/ai-client.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(await readFile(new URL('../../js/ai-client.js', import.meta.url)));
      return;
    }
    if (req.url === '/config.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end('export const WORKER_URL=' + JSON.stringify(base));
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(404);
      res.end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (req.url === '/finished') {
      res.end();
      resolveDone(data);
      return;
    }
    if (req.url !== '/api/generate') throw Error('unknown endpoint');
    const input = validateRequest(data);
    seen.push({ text: input.text, image: Boolean(input.image) });
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: '로컬 테스트 공급자 한도' }));
  } catch (e) {
    res.writeHead(400);
    res.end('{}');
    resolveDone({ error: e.message });
  }
});
try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  child = spawn(
    executable,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-background-networking',
      '--no-first-run',
      '--disable-sync',
      '--user-data-dir=' + profile,
      base,
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  child.on('error', (e) => resolveDone({ error: e.message }));
  timer = setTimeout(() => resolveDone({ error: 'headless browser timeout' }), 30000);
  const result = await done;
  assert.equal(result.error, '');
  assert.deepEqual(seen, [
    { text: '', image: true },
    { text: '문구만', image: false },
    { text: '둘 다', image: true },
  ]);
  console.log(
    'PASS: browser encodes 2048px image for server validation, refuses unconsented transfer, suppresses duplicate click, sends all three input types, and cancels before sending.',
  );
} finally {
  clearTimeout(timer);
  if (child && child.exitCode === null) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
  }
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
}
