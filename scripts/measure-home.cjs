// Run against scripts/preview-home.cjs after a production build.
const { spawn } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const out = path.resolve('home-performance');
  await fs.mkdir(out, { recursive: true });
  let chrome, socket, browser;
  async function launch(executable) {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trengdi-perf-'));
    const child = spawn(executable, [
      '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile,
      '--no-first-run', '--no-default-browser-check', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let failure, stderr = '';
    child.on('error', error => { failure = error; });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-2000); });
    child.on('exit', code => { failure = Error('Browser exited: ' + code); });
    for (let i = 0; i < 100; i++) {
      if (failure) break;
      try {
        const port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
        if (port) return { child, port };
      } catch {}
      await sleep(200);
    }
    child.kill();
    throw Error((failure?.code || failure?.message || 'Startup timed out') + (stderr ? ' ' + stderr : ''));
  }
  try {
    const candidates = [
      ['Chrome', process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'],
      ['Edge', process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
    ];
    let port;
    const errors = [];
    for (const [name, executable] of candidates) {
      try {
        const result = await launch(executable);
        chrome = result.child; port = result.port; browser = name;
        console.log('Measuring with ' + name);
        break;
      } catch (error) { errors.push(name + ': ' + error.message); }
    }
    if (!port) throw Error('No browser available. ' + errors.join(' | '));
    console.log('Connecting to browser');
    const version = await (await fetch('http://127.0.0.1:' + port + '/json/version', { signal: AbortSignal.timeout(15000) })).json();
    socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    console.log('DevTools connected');
    let id = 0;
    const pending = new Map(), listeners = new Map();
    socket.on('message', raw => {
      const msg = JSON.parse(raw);
      if (msg.id) {
        const p = pending.get(msg.id);
        if (p) { pending.delete(msg.id); msg.error ? p.reject(Error(msg.error.message)) : p.resolve(msg.result); }
      } else (listeners.get(msg.method) || []).forEach(fn => fn(msg.params));
    });
    const on = (method, fn) => listeners.set(method, [...(listeners.get(method) || []), fn]);
    let pageSession;
    const send = (method, params = {}, session = pageSession) => new Promise((resolve, reject) => {
      const n = ++id;
      const timer = setTimeout(() => { pending.delete(n); reject(Error('DevTools timeout: ' + method)); }, 30000);
      pending.set(n, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      socket.send(JSON.stringify({ id: n, method, params, ...(session ? { sessionId: session } : {}) }));
    });
    await send('Browser.getVersion');
    const target = await send('Target.createTarget', { url: 'about:blank' });
    pageSession = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    const browserSend = (method, params) => send(method, params, null);
    const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
    await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
    await send('Emulation.setCPUThrottlingRate', { rate: 4 });
    // Chrome DevTools Slow 4G approximation, in bytes per second.
    await send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__homePerf = { tasks: [], shifts: [], events: [], frames: [] };
      for (const [type, key] of [['longtask','tasks'], ['layout-shift','shifts'], ['event','events']]) {
        try { new PerformanceObserver(list => {
          for (const e of list.getEntries()) window.__homePerf[key].push({duration:e.duration, value:e.value, recent:e.hadRecentInput, interactionId:e.interactionId});
        }).observe({type, buffered:true, durationThreshold:16}); } catch {}
      }
      let last;
      function frame(t) { if(last !== undefined) window.__homePerf.frames.push(t-last); last=t; requestAnimationFrame(frame); }
      requestAnimationFrame(frame);
    ` });
    let requests = [], responses = new Map();
    on('Network.requestWillBeSent', p => requests.push(p.request.url));
    on('Network.responseReceived', p => responses.set(p.requestId, { url: p.response.url, mime: p.response.mimeType, cached: p.response.fromDiskCache || p.response.fromServiceWorker }));
    on('Network.loadingFinished', p => { const r = responses.get(p.requestId); if (r) r.bytes = p.encodedDataLength; });
    const results = [];
    const url = process.env.HOME_PREVIEW_URL || 'http://127.0.0.1:4173/';
    async function record(name, action) {
      console.log('Recording ' + name);
      requests = []; responses = new Map();
      await evaluate('if(window.__homePerf) { for (const k of Object.keys(window.__homePerf)) window.__homePerf[k]=[]; }');
      await browserSend('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,cc,disabled-by-default-devtools.timeline.frame', transferMode: 'ReturnAsStream' });
      const status = await action();
      console.log('Action finished ' + name);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(path.join(out, name + '-page.png'), Buffer.from(shot.data, 'base64'));
      const complete = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Trace completion timeout')), 30000);
        const fn = p => { listeners.set('Tracing.tracingComplete', (listeners.get('Tracing.tracingComplete') || []).filter(x => x !== fn)); clearTimeout(timer); resolve(p); };
        on('Tracing.tracingComplete', fn);
      });
      await browserSend('Tracing.end');
      const { stream } = await complete;
      const chunks = [];
      while (true) { const part = await browserSend('IO.read', { handle: stream, size: 1048576 }); chunks.push(Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8')); if (part.eof) break; }
      await browserSend('IO.close', { handle: stream });
      await fs.writeFile(path.join(out, name + '.json'), Buffer.concat(chunks));
      const perf = await evaluate('window.__homePerf || {}');
      const frames = (perf.frames || []).filter(x => x > 0 && x < 1000);
      const average = frames.length ? frames.reduce((a,b) => a+b,0)/frames.length : null;
      const interactions = (perf.events || []).filter(e => e.interactionId).map(e => e.duration);
      const byInteraction = new Map();
      for (const event of perf.events || []) if (event.interactionId) byInteraction.set(event.interactionId, Math.max(byInteraction.get(event.interactionId) || 0, event.duration));
      const ranked = [...byInteraction.values()].sort((a,b) => b-a);
      const sortedFrames = [...frames].sort((a,b) => a-b);
      const images = [...responses.values()].filter(r => r.mime?.startsWith('image/'));
      console.log('Saved ' + name);
      results.push({ scenario: name, status, requests: requests.length, averageFrameMs: average, estimatedFps: average ? 1000/average : null,
        p95FrameMs: sortedFrames.length ? sortedFrames[Math.min(sortedFrames.length-1, Math.floor(sortedFrames.length*.95))] : null,
        inpEstimateMs: ranked.length ? ranked[Math.min(ranked.length-1, Math.floor(ranked.length*.02))] : null,
        maxObservedInteractionMs: interactions.length ? Math.max(...interactions) : null,
        cls: (perf.shifts || []).filter(e => !e.recent).reduce((a,e) => a+(e.value||0),0),
        longTasks: (perf.tasks || []).filter(e => e.duration > 50).length, images });
    }
    const click = async selector => {
      const point = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
      if (!point) return false;
      await send('Input.dispatchMouseEvent', { type:'mousePressed', button:'left', clickCount:1, ...point });
      await send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', clickCount:1, ...point });
      return true;
    };
    await record('01-cold', async () => { await send('Page.navigate', { url }); await sleep(15000); return 'cold navigation'; });
    await record('01-warm', async () => { await send('Page.reload'); await sleep(10000); return 'reload with cache'; });
    await record('02-scroll-slider', async () => {
      await evaluate('window.__homePerf.frames=[]; window.__homePerf.tasks=[]; window.__homePerf.shifts=[]; window.__homePerf.events=[]');
      for (const deltaY of [900,900,900,-900,-900,-900]) {
        await send('Input.dispatchMouseEvent', { type:'mouseWheel', x:300, y:400, deltaX:0, deltaY }); await sleep(450);
      }
      const banner = await evaluate(`(() => { const e=document.querySelector('.swiper'); if(!e) return null; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return {x:r.x+r.width*.8,y:r.y+r.height*.4,dx:r.width*.55}; })()`);
      if (!banner) return 'scroll only; slider unavailable';
      await send('Input.dispatchMouseEvent', {type:'mousePressed',button:'left',clickCount:1,x:banner.x,y:banner.y});
      for (let i=1;i<=8;i++) {
        await send('Input.dispatchMouseEvent', {type:'mouseMoved',button:'left',buttons:1,x:banner.x-banner.dx*i/8,y:banner.y});
        await sleep(16);
      }
      await send('Input.dispatchMouseEvent', {type:'mouseReleased',button:'left',clickCount:1,x:banner.x-banner.dx,y:banner.y});
      await sleep(1000);
      return 'scroll and banner drag';
    });
    await record('03-promotion', async () => {
      await evaluate('Object.keys(localStorage).filter(k => k.startsWith("sobatniaga-promo-dismissed-")).forEach(k => localStorage.removeItem(k))');
      await send('Page.reload'); await sleep(12000);
      const promoShot = await send('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(path.join(out, '03-promotion-before-page.png'), Buffer.from(promoShot.data, 'base64'));
      const closed = await click('[aria-label="Tutup promo"]'); await sleep(800);
      return closed ? 'promotion closed' : 'promotion unavailable or already shown';
    });
    await record('04-detail', async () => {
      await evaluate('document.querySelector(".trengdi-product-card")?.scrollIntoView({block:"center"})'); await sleep(800);
      const clicked = await click('.trengdi-product-card'); await sleep(2500);
      return clicked ? 'product clicked' : 'product unavailable';
    });
    await fs.writeFile(path.join(out, 'results.json'), JSON.stringify({ browser, cpuRate:4, network:'Slow 4G approximation', results }, null, 2));
    console.log('Results:', out);
  } finally {
    socket?.close(); chrome?.kill();
    // The temporary Chrome profile is left for OS cleanup.
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
