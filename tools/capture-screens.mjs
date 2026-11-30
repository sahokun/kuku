/**
 * 保存データを差し替えた状態で、指定した画面を画面サイズごとに撮り、最後に保存データを元に戻す。
 * 起動済みの Chrome の、index.html を開いた既存のタブを使う（タブは作らない）。
 * アプリは離脱のときに今の状態を保存し直すので、戻す前に保存を止めてから書き戻し、読み込み直す。
 * --fake-clock のときは、時計と読み上げを差し替えて、--setup の中から __advance(ms)・__playUntil(条件) で時計を進められるようにする。
 * 使い方は tools/README.md の「画面を撮る」。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { connectTab } from './cdp.mjs';

const STORAGE_KEY = 'kuku:learning:v1';
const DEFAULT_SIZES = '320x480,375x548,320x568,360x640,390x664,390x844,430x740,844x390';
const SETTLE_MS = 150;
const LOAD_TIMEOUT_MS = 10000;
// Same fake clock and speech as verify-browser.mjs: __advance(ms) runs the app's timers in 50ms steps, and each spoken line ends
// 1.4s later. document.hidden is overridden because a tab behind another window (or a minimized one) pauses the game.
const FAKE_CLOCK_SOURCE = `
  window.__clock=0;window.__timers=[];window.__pendingSpeech=null;
  Object.defineProperty(document,'hidden',{get:()=>false});Object.defineProperty(document,'visibilityState',{get:()=>'visible'});
  document.addEventListener('DOMContentLoaded',()=>{
    KukuSound.prepare=async()=>true;
    KukuSound.speak=(text,onDone)=>{window.__pendingSpeech={onDone,left:1400};return true;};
    KukuSound.cancelSpeech=()=>{window.__pendingSpeech=null;};
  });
  const nativeNow=Date.now;Date.now=()=>nativeNow()+window.__clock;
  Object.defineProperty(performance,'now',{value:()=>window.__clock});
  window.setInterval=(fn,ms)=>{window.__timers.push({fn,ms,last:0});return window.__timers.length;};
  window.clearInterval=id=>{if(window.__timers[id-1])window.__timers[id-1].fn=()=>{};};
  window.__advance=ms=>{for(let i=0;i<ms;i+=50){
    window.__clock+=50;
    const pending=window.__pendingSpeech;
    if(pending){pending.left-=50;if(pending.left<=0){window.__pendingSpeech=null;pending.onDone?.(true);}}
    for(const t of window.__timers){if(window.__clock-t.last>=t.ms){t.last=window.__clock;t.fn();}}
  }};
  // Steps the clock and yields between steps, so async work such as preparing the voices can finish; returns whether done() came true.
  window.__playUntil=async(done,limitMs=180000)=>{for(let ms=0;ms<limitMs&&!done();ms+=250){window.__advance(250);await new Promise(r=>setTimeout(r));}return !!done();};
`;

const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        setup: { type: 'string' },
        fresh: { type: 'boolean', default: false },
        'fake-clock': { type: 'boolean', default: false },
        click: { type: 'string', multiple: true, default: [] },
        sizes: { type: 'string', default: DEFAULT_SIZES },
        name: { type: 'string', default: 'screen' }
    }
});
const endpoint = positionals[0] || 'http://127.0.0.1:9223';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Chrome on Windows opens a WSL checkout as file://wsl.localhost/..., which this path cannot produce; pass that URL as the second argument.
const target = positionals[1] || pathToFileURL(path.join(root, 'index.html')).href;
const outDir = process.platform === 'win32' ? path.join(process.env.TEMP, 'kuku-check') : '/tmp/kuku-check';

/**
 * 「幅x高さ」をカンマで並べた文字列を、画面サイズの配列にする。
 * @param {string} text 例: 320x480,390x664
 * @returns {{width: number, height: number}[]} 画面サイズ
 */
function parseSizes(text) {
    return text.split(',').map(item => {
        const match = /^(\d+)x(\d+)$/.exec(item.trim());
        if (!match) throw Error(`--sizes: "${item}" is not WIDTHxHEIGHT (e.g. 320x480)`);
        return { width: Number(match[1]), height: Number(match[2]) };
    });
}

const sizes = parseSizes(options.sizes);
const setupCode = options.setup ? await fs.readFile(options.setup, 'utf8') : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { send, evaluate, call, close, errors } = await connectTab(endpoint, target);

/** 読み込み直して、アプリの準備ができるまで待つ。 */
async function reloadApp() {
    await send('Page.reload');
    const started = performance.now();
    while (!await evaluate(`document.readyState==='complete' && typeof KukuStore!=='undefined'`).catch(() => false)) {
        if (performance.now() - started > LOAD_TIMEOUT_MS) throw Error('the app did not finish loading after reload');
        await sleep(100);
    }
    await sleep(SETTLE_MS);
}

/** 保存を止めたうえで、保存データを value にする（null なら消す）。 */
async function writeStorage(value) {
    await evaluate(`KukuStore.save=()=>true;KukuStore.queueSave=()=>{};`);
    await call((key, saved) => saved === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved), STORAGE_KEY, value);
}

/** 1つの画面サイズで、指定のクリックをしてから撮り、スクロールせずに収まるかを返す。 */
async function captureAt({ width, height }) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < height });
    await sleep(SETTLE_MS);
    for (const selector of options.click) {
        const found = await call(css => { const el = document.querySelector(css); el?.click(); return !!el; }, selector);
        if (!found) throw Error(`--click: no element matches "${selector}" at ${width}x${height}`);
        await sleep(SETTLE_MS);
    }
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(outDir, `${options.name}-${width}x${height}.png`);
    await fs.writeFile(file, Buffer.from(shot.data, 'base64'));
    const fits = await evaluate(`document.documentElement.scrollHeight<=innerHeight+1 && document.documentElement.scrollWidth<=innerWidth+1`);
    console.log(`${fits ? 'FITS   ' : 'SCROLLS'} ${width}x${height} SCREENSHOT ${file}`);
}

await fs.mkdir(outDir, { recursive: true });
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
const original = await call(key => localStorage.getItem(key), STORAGE_KEY);
let injected = null;
try {
    if (options['fake-clock']) injected = await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_CLOCK_SOURCE });
    if (options.fresh) await writeStorage(null);
    if (options.fresh || injected) await reloadApp();
    // The developer's own setup file runs as given; replMode lets it use top-level await without wrapping it in more code.
    if (setupCode) {
        const r = await send('Runtime.evaluate', { expression: setupCode, replMode: true, awaitPromise: true, userGesture: true });
        if (r.exceptionDetails) throw Error(`--setup failed: ${JSON.stringify(r.exceptionDetails)}`);
    }
    for (const size of sizes) await captureAt(size);
    if (errors.length) throw Error(`page exceptions: ${JSON.stringify(errors)}`);
} finally {
    if (injected) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injected.identifier });
    await writeStorage(original);
    await send('Emulation.setFocusEmulationEnabled', { enabled: false });
    await send('Emulation.clearDeviceMetricsOverride');
    await reloadApp();
    const restored = await call(key => localStorage.getItem(key), STORAGE_KEY);
    close();
    if (restored !== original) throw Error('the saved data was not restored; check kuku:learning:v1 by hand');
    console.log('RESTORED saved data');
}
