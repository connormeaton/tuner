// Quick checks for the tuner page (run: node tests/app_test.js)
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "app", "assets", "index.html"), "utf8");
const js = html.split("<script>")[1].split("</script>")[0];

const cl = () => ({ _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
  toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } });
const els = {};
const el = id => els[id] || (els[id] = { id, innerHTML: "", textContent: "", disabled: false, classList: cl() });
const keys = Array.from({ length: 24 }, (_, k) => ({ dataset: { i: String(k % 12) }, classList: cl() }));
global.document = { getElementById: el, querySelectorAll: () => keys, addEventListener() {}, hidden: false };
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
    createGain() { return { gain: param(1), connect() {} }; } };
} };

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
check("starts on A4, not playing", note === 9 && octave === 4 && !playing && els.hz.textContent === "440.00 Hz" && els.hubtext.textContent === "play");
selectNote(0);
check("tapping C plays C4 at 261.63 Hz", playing && els.hz.textContent === "261.63 Hz" && log.some(e => e[0] === "start" && near(e[1], 261.6256)) && els.hubtext.textContent === "stop");
selectNote(4);
check("tapping E while playing glides to 329.63 Hz (no restart)", log.filter(e => e[0] === "start").length === 1 && near(log.at(-1)[1], 329.6276));
setOctave(5);
check("octave up glides to E5 659.26 Hz", near(log.at(-1)[1], 659.2551) && els.oct.textContent === 5);
toggle();
check("centre button stops the tone", !playing && log.at(-1)[0] === "stop" && els.hubtext.textContent === "play");
setOctave(99); check("octave capped at 7", octave === 7 && els.up.disabled);
setOctave(-5); check("octave floor at 1", octave === 1 && els.down.disabled);
selectNote(6); const txt = els.note.innerHTML.replace(/<[^>]+>/g, "");
check("sharps show the flat name too", txt.includes("F♯") && txt.includes("G♭"));
check("selected note is highlighted on wheel and piano", keys.filter(k => k.classList.contains("on")).every(k => k.dataset.i === "6") && keys.filter(k => k.classList.contains("on")).length === 2);
check("back button stops a playing tone first", handleBack() === true && !playing && handleBack() === false);
check("note and octave are remembered", JSON.parse(localStorage.d.tuner_v1).note === 6 && JSON.parse(localStorage.d.tuner_v1).octave === 1);
`);
process.exit(failures ? 1 : 0);
