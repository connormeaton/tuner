// Calibrates the packed recordings with Tonus's own pitch detector, so its reference tones read dead centre.
// Run after tools/build_samples.py:   node tools/calibrate.mjs
// It serves app/assets, opens the page in headless Chrome, plays each recording at its own note through the
// app's playback path, measures it with detectPitch, and folds what's left into SAMPLE_TUNE in each samples file.
// (Low guitar and double-bass recordings have a weak fundamental, so the detector may read them an octave up:
// those are measured on the octave, which gives the same correction.)
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "app", "assets");
const HTTP = 8795, CDP = 9345, PROFILE = "/tmp/tonus-calibrate-profile";
const server = spawn("python3", ["-m", "http.server", String(HTTP), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
fs.rmSync(PROFILE, { recursive: true, force: true });
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${PROFILE}`, "--autoplay-policy=no-user-gesture-required", "about:blank"]);
const done = code => { chrome.kill("SIGKILL"); server.kill("SIGKILL"); process.exit(code); };
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${CDP}/json`); break; } catch { await new Promise(r => setTimeout(r, 500)); } }
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {};
ws.onmessage = m => { const d = JSON.parse(m.data); if (pend[d.id]) { pend[d.id](d.result); delete pend[d.id]; } };
const send = (method, params = {}) => new Promise(r => { pend[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
const ev = async e => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
for (let i = 0; i < 30; i++) { try { await fetch(`http://127.0.0.1:${HTTP}/index.html`); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
await send("Page.navigate", { url: `http://127.0.0.1:${HTTP}/index.html` });
for (let i = 0; ; i++) {                       // wait for the app to be ready
  await new Promise(r => setTimeout(r, 500));
  try { if (await ev(`typeof samplesFor === "function"`)) break; } catch (e) {}
  if (i > 40) { console.log("the page didn't load"); done(1); }
}
const files = fs.readdirSync(path.join(ROOT, "samples")).filter(f => f.endsWith(".js")).map(f => f.slice(0, -3));
let bad = 0;
for (const file of files) {
  process.stdout.write(`${file} … `);
  const res = await ev(`(async () => {
    const set = await samplesFor(${JSON.stringify(file)}), held = HELD.has(${JSON.stringify(file)}), out = {};
    for (const k of Object.keys(set)) {
      const m = +k, f = 440 * Math.pow(2, (m - 69) / 12), buf = set[k], sr = 48000;
      const off = new OfflineAudioContext(1, sr * 1.6, sr), s = off.createBufferSource();
      s.buffer = buf; s.playbackRate.value = Math.pow(2, -buf.tune / 12);
      if (held) { s.loop = true; s.loopStart = buf.loopFrom; s.loopEnd = buf.loopTo; }
      s.connect(off.destination); s.start(0, held ? OFFSET : 0);
      const o = (await off.startRendering()).getChannelData(0), cs = [];
      for (let t = 0.15; t < 1.4; t += 0.04) {
        const p = detectPitch(o.subarray(Math.floor(t * sr), Math.floor(t * sr) + (f < 100 ? 8192 : 4096)), sr, 25, 4500);
        if (!p) continue;
        let c = 1200 * Math.log2(p.freq / f); c -= 1200 * Math.round(c / 1200);   // read an octave out: same pitch class
        cs.push(c);
      }
      cs.sort((a, b) => a - b);
      out[k] = { tune: buf.tune, cents: cs.length >= 5 ? cs[cs.length >> 1] : null };
    }
    return out;
  })()`);
  const tune = {}; let worst = 0;
  for (const [k, { tune: t, cents }] of Object.entries(res)) {
    if (cents === null) { console.log(`  ${file} ${k}: couldn't measure, kept ${t}`); tune[k] = t; bad++; continue; }
    tune[k] = Math.round((t + cents / 100) * 1000) / 1000; worst = Math.max(worst, Math.abs(cents));
  }
  const p = path.join(ROOT, "samples", file + ".js"), src = fs.readFileSync(p, "utf8");
  const line = `(window.SAMPLE_TUNE = window.SAMPLE_TUNE || {})[${JSON.stringify(file)}] = ${JSON.stringify(tune)};`;
  fs.writeFileSync(p, src.replace(/^\(window\.SAMPLE_TUNE = .*$/m, line));
  console.log(`${Object.keys(tune).length} recordings, largest correction this pass ${worst.toFixed(1)} cents`);
}
if (bad) console.log(`${bad} recording(s) too short-lived for the app's detector: kept the packing tool's measurement`);
done(0);
