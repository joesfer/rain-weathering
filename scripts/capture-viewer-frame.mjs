// Capture a frame of the viewer from headless Chrome, rendering WebGPU through SwiftShader.
//
//   node scripts/capture-viewer-frame.mjs <url> <out.png> [width] [height] [waitMs] [evalAfter] [wheelSteps]
//
// Headless Chrome can't composite a WebGPU canvas into a screenshot, so the frame is taken by
// pressing the page's own Save PNG and collecting the download. <out>-ui.png is a plain screenshot
// of the page chrome. evalAfter is a JavaScript expression run after loading; wheelSteps zooms in.
import { spawn } from 'node:child_process';
import { writeFileSync, readdirSync, copyFileSync, existsSync } from 'node:fs';
const [url, out, w = '1200', h = '900', waitMs = '15000', evalAfter = '', wheel = '0'] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan',
  '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', `--remote-debugging-port=${port}`, `--window-size=${w},${h}`,
  '--hide-scrollbars', '--user-data-dir=/tmp/cdp-profile-' + port, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled') console.log('console.' + m.params.type + ':', m.params.args.map((a) => a.value ?? a.description).join(' '));
  else if (m.method === 'Runtime.exceptionThrown') console.log('exception:', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const dl = '/tmp/dl-' + port; (await import('node:fs')).rmSync(dl, { recursive: true, force: true });
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await sleep(+waitMs);
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
for (let i = 0; i < +wheel; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: +w / 2, y: +h / 2, deltaX: 0, deltaY: -120 }); await sleep(50); }
if (+wheel) await sleep(+waitMs / 2);
if (evalAfter) { console.log('eval:', JSON.stringify(await evaluate(evalAfter))); await sleep(+waitMs / 2); }
console.log('message:', await evaluate(`document.getElementById('message').hidden ? '' : document.getElementById('message').textContent`));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out.replace(/\.png$/, '-ui.png'), Buffer.from(shot.result.data, 'base64'));
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Save PNG').click()`);
for (let i = 0; i < 600; i++) {
  await sleep(200);
  const files = existsSync(dl) ? readdirSync(dl).filter((f) => f.endsWith('.png')) : [];
  if (files.length) { await sleep(300); copyFileSync(dl + '/' + files[0], out); console.log('saved', out); break; }
}
console.log('status:', await evaluate(`[...document.querySelectorAll('.status div')].map(d => d.textContent).join(' | ')`));
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
