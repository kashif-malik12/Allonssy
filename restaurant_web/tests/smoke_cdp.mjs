// Headless Chrome CDP smoke test for Allonssy Restaurant Web (zero external dependencies)
// Usage: node restaurant_web/tests/smoke_cdp.mjs [url]
import { spawn } from 'node:child_process';
import http from 'node:http';

const url = process.argv[2] || 'https://web-preview.allonssy.com/?template=1';
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9231;
const getJson = (u) => new Promise((res, rej) => http.get(u, r => {
  let d = ''; r.on('data', c => d += c);
  r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
}).on('error', rej));

const chrome = spawn(chromePath, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
try {
  const targets = await getJson(`http://127.0.0.1:${port}/json/list`);
  const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 1;
  const send = (method, params = {}) => new Promise(res => {
    const myId = id++;
    const h = ev => { const m = JSON.parse(ev.data); if (m.id === myId) { ws.removeEventListener('message', h); res(m.result); } };
    ws.addEventListener('message', h); ws.send(JSON.stringify({ id: myId, method, params }));
  });
  const errors = []; const urls = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
    if (m.method === 'Network.requestWillBeSent') urls.push(m.params.request.url);
  });
  await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable'); await send('Page.enable');
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 5000));
  const res = await send('Runtime.evaluate', { expression: 'JSON.stringify({title:document.title,hasStore:!!document.querySelector(".storefront"),cards:document.querySelectorAll(".sf-card").length})', returnByValue: true });
  const cdnHit = urls.some(u => u.includes('cdn.tailwindcss.com'));
  const twHit = urls.some(u => u.includes('tailwind.css'));
  console.log({ url, dom: JSON.parse(res.result.value), cdnHit, twHit, errors });
  ws.close();
  if (cdnHit || !twHit || errors.length) process.exitCode = 1;
} finally { chrome.kill(); }
