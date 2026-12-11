// Quick checks for the tuner page (run: node tests/app_test.js)
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "app", "assets", "index.html"), "utf8");
const js = html.split("<script>")[1].split("</script>")[0];

const cl = () => ({ _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
  toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } });
const els = {};
const el = id => els[id] || (els[id] = { id, innerHTML: "", textContent: "", disabled: false, hidden: true, className: "", style: {}, setAttribute(k, v) { this[k] = v; }, classList: cl() });
const keys = Array.from({ length: 24 }, (_, k) => ({ dataset: { i: String(k % 12) }, classList: cl() }));
global.document = { getElementById: el, querySelectorAll: () => keys, addEventListener() {}, hidden: false, body: { classList: cl() } };
global.performance = { now: () => Date.now() };
global.requestAnimationFrame = () => 1; global.cancelAnimationFrame = () => {};
global.navigator = {};
global.location = { protocol: "file:" };
global.localStorage = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
// minimal fake Web Audio
const log = [];
const param = v => ({ value: v, setValueAtTime(x) { this.value = x; }, linearRampToValueAtTime(x) { this.value = x; },
  setTargetAtTime(x) { this.value = x; log.push(["glide", x]); }, cancelScheduledValues() {} });
global.window = { AudioContext: function () {
  return { currentTime: 0, state: "running", destination: {}, resume() {},
    createOscillator() { const o = { type: "", frequency: param(0), connect() {}, start() { log.push(["start", o.frequency.value]); }, stop() { log.push(["stop"]); } }; return o; },
    createGain() { return { gain: param(1), connect() {} }; },
    sampleRate: 48000,
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; },
    createAnalyser() { return { fftSize: 0, getFloatTimeDomainData(b) { b.set(micSignal.subarray(0, b.length)); } }; } };
} };

// synthetic microphone signals
const SR = 48000;
const tone = (f, parts = [[1, 1]], n = 4096) => Float32Array.from({ length: n }, (_, i) => parts.reduce((s, [h, a]) => s + 0.3 * a * Math.sin(2 * Math.PI * f * h * i / SR + h), 0));
let micSignal = tone(440);
let failures = 0;
const check = (label, ok) => { console.log(`${ok ? "ok  " : "FAIL"} ${label}`); if (!ok) failures++; };
const near = (a, b) => Math.abs(a - b) < 0.005;
eval(js + `
check("A4 = 440 Hz", freq(9, 4) === 440);
check("A3 = 220, A5 = 880", near(freq(9, 3), 220) && near(freq(9, 5), 880));
check("middle C (C4) = 261.63 Hz", near(+freq(0, 4).toFixed(2), 261.63));
check("guitar strings E2 82.41 · A2 110 · D3 146.83 · G3 196.00 · B3 246.94 · E4 329.63",
  [[4,2,82.41],[9,2,110],[2,3,146.83],[7,3,196.00],[11,3,246.94],[4,4,329.63]].every(([n,o,f]) => near(+freq(n,o).toFixed(2), f)));
check("C♯4 = 277.18 Hz", near(+freq(1, 4).toFixed(2), 277.18));
check("starts on A4, not playing", note === 9 && octave === 4 && !playing && els.hz.textContent === "440.00 Hz" && !els.wheel.classList.contains("playing"));
selectNote(0);
check("tapping C plays C4 at 261.63 Hz", playing && els.hz.textContent === "261.63 Hz" && log.some(e => e[0] === "start" && near(e[1], 261.6256)) && els.wheel.classList.contains("playing"));
selectNote(4);
check("tapping E while playing glides to 329.63 Hz (no restart)", log.filter(e => e[0] === "start").length === 1 && near(log.at(-1)[1], 329.6276));
setOctave(5);
check("octave up glides to E5 659.26 Hz", near(log.at(-1)[1], 659.2551) && els.oct.textContent === 5);
toggle();
check("centre button stops the tone", !playing && log.at(-1)[0] === "stop" && !els.wheel.classList.contains("playing"));
setOctave(99); check("octave capped at 7", octave === 7 && els.up.disabled);
setOctave(-5); check("octave floor at 1", octave === 1 && els.down.disabled);
selectNote(6); const txt = els.note.innerHTML.replace(/<[^>]+>/g, "");
check("sharps show the flat name too", txt.includes("F♯") && txt.includes("G♭"));
check("selected note is highlighted on wheel and piano", keys.filter(k => k.classList.contains("on")).every(k => k.dataset.i === "6") && keys.filter(k => k.classList.contains("on")).length === 2);
check("back button stops a playing tone first", handleBack() === true && !playing && handleBack() === false);
check("note and octave are remembered", JSON.parse(localStorage.d.tuner_v1).note === 6 && JSON.parse(localStorage.d.tuner_v1).octave === 1);

// ---- listen mode: pitch detection ----
const cents = f => nearest(f).cents;
check("hears pure tones E2 · A2 · G3 · E4 · A4 · A5 · E6 within 1 cent",
  [82.41, 110, 196, 329.63, 440, 880, 1318.51].every(f => { const p = detectPitch(tone(f), SR); return p && Math.abs(1200 * Math.log2(p.freq / f)) < 1; }));
check("guitar-like tone with loud overtones still reads A2 (no octave mistakes)",
  (p => p && Math.abs(1200 * Math.log2(p.freq / 110)) < 2)(detectPitch(tone(110, [[1, .4], [2, 1], [3, .7], [4, .5], [5, .3]]), SR)));
check("445 Hz reads A4, 19.6 cents sharp", (n => n.note === 9 && n.octave === 4 && Math.abs(n.cents - 19.56) < 0.3)(nearest(detectPitch(tone(445), SR).freq)));
check("436 Hz reads A4, 15.8 cents flat", Math.abs(cents(detectPitch(tone(436), SR).freq) + 15.81) < 0.3);
check("silence reads nothing", detectPitch(new Float32Array(4096), SR) === null);
check("random noise reads nothing", detectPitch(Float32Array.from({ length: 4096 }, () => Math.random() - .5), SR) === null);
listening = true;
showPitch(441); check("1 cent off shows in tune (green)", els.status.textContent === "in tune" && els.gauge.classList.contains("intune") && els.lnote.innerHTML.startsWith("A"));
showPitch(430); check("flat note says tune up, needle left", els.status.textContent.startsWith("flat") && els.needle.style.transform.includes("rotate(-"));
showPitch(450); check("sharp note says tune down, needle right", els.status.textContent.startsWith("sharp") && !els.needle.style.transform.includes("rotate(-") && els.needle.style.transform !== "rotate(0deg)");
showPitch(2000); check("needle stops at the edge of the dial", Math.abs(parseFloat(els.needle.style.transform.slice(7))) <= 65);
listening = false;
global.peek = src => eval(src);   // later async checks run inside the page's scope
`);
(async () => {
  // fake microphone: entering listen mode stops the tone, asks for the mic, and stops it again on leaving
  global.stopped = 0; global.asked = null;
  navigator.mediaDevices = { getUserMedia: async c => { asked = c; return { getTracks: () => [{ stop() { stopped++; } }] }; } };
  peek(`
    selectNote(9); setOctave(4);
    micSignal = tone(329.63);
    toggleListen();
  `);
  await new Promise(r => setTimeout(r, 10));
  peek(`
    check("mic button switches to listen mode and stops the tone", listening && !playing && document.body.classList.contains("listen") && els.modeBtn["aria-label"] === "back to tones");
    check("asks for raw microphone audio (no echo cancelling / auto gain)", asked.audio.echoCancellation === false && asked.audio.autoGainControl === false);
    check("hears an E4 from the mic", els.lnote.innerHTML.startsWith("E") && els.lhz.textContent.startsWith("329."));
    check("back button leaves listen mode and releases the mic", handleBack() === true && !listening && stopped === 1 && !document.body.classList.contains("listen"));
    navigator.mediaDevices.getUserMedia = async () => { throw new Error("denied"); };
    toggleListen();
  `);
  await new Promise(r => setTimeout(r, 10));
  peek(`
    check("denied microphone shows a helpful message", !els.err.hidden && els.err.textContent.includes("Microphone"));
    stopAll(); check("stopAll (app paused) leaves listen mode", !listening && !playing);
  `);
  process.exit(failures ? 1 : 0);
})();

