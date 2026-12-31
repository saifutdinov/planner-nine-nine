// A tiny harness: serves site/ and drives a headless Chrome over its debugging protocol. No dependencies.
// CHROME points to another browser binary if needed.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = fileURLToPath(new URL('../site', import.meta.url));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const START_LIMIT = 15_000; // ms for Chrome to print its address

export const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

async function serve() {
  const server = createServer(async (request, response) => {
    const path = join(SITE, request.url === '/' ? 'index.html' : request.url);
    try {
      if (!path.startsWith(SITE + sep)) throw new Error('Outside the site');
      const body = await readFile(path);
      response.writeHead(200, { 'content-type': TYPES[extname(path)] }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((ready) => { server.listen(0, '127.0.0.1', ready); });
  return server;
}

function connect(url) {
  const socket = new WebSocket(url);
  const waiting = new Map();
  const listeners = [];
  let last = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) {
      listeners.forEach((run) => run(message));
      return;
    }
    const { resolve, reject } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    last += 1;
    waiting.set(last, { resolve, reject });
    socket.send(JSON.stringify({ id: last, method, params, sessionId }));
  });
  return new Promise((ready) => {
    socket.onopen = () => ready({ send, listen: (run) => listeners.push(run) });
  });
}

export async function launch() {
  const server = await serve();
  const profile = await mkdtemp(join(tmpdir(), 'planner-e2e-'));
  const flags = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio'];
  const chrome = spawn(CHROME, [...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise((done) => { chrome.once('exit', done); });
  const address = await new Promise((found, failed) => {
    let log = '';
    chrome.once('error', failed);
    chrome.once('exit', () => failed(new Error(`Chrome has stopped: ${log}`)));
    const limit = setTimeout(() => chrome.kill(), START_LIMIT);
    chrome.stderr.on('data', (part) => {
      log += part;
      const match = log.match(/ws:\/\/\S+/);
      if (!match) return;
      clearTimeout(limit);
      found(match[0]);
    });
  });
  const { send, listen } = await connect(address);
  const errors = [];
  listen(({ method, params }) => {
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description);
  });
  const url = `http://127.0.0.1:${server.address().port}/`;

  return {
    errors,
    tab: () => openTab(send, url),
    async close() {
      await send('Browser.close').catch(() => {});
      await exited;
      server.close();
      await rm(profile, { recursive: true, force: true });
    },
  };
}

async function openTab(send, url) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  const run = async (code, ...args) => {
    const expression = `(${code})(...${JSON.stringify(args)})`;
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
    return result.value;
  };
  // Cells are counted as in the page: block * 9 + place.
  const middleOf = (cell, part = '.open') => run((n, selector) => {
    const box = document.querySelectorAll('.cell')[n].querySelector(selector).getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  }, cell, part);

  return {
    call,
    run,
    middleOf,
    async open(path = '') {
      await call('Page.navigate', { url: url + path });
      await sleep(400);
    },
    async type(text) {
      await call('Input.insertText', { text });
    },
    async press(key, windowsVirtualKeyCode) {
      for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode });
    },
    async mouse(type, [x, y], buttons = 1) {
      await call('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && buttons === 0 ? 'none' : 'left', buttons, clickCount: 1 });
    },
    async touch(type, points) {
      await call('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    },
    async chooseFile(path) {
      const { root } = await call('DOM.getDocument');
      const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
      await call('DOM.setFileInputFiles', { files: [path], nodeId });
      await sleep(200);
    },
  };
}
