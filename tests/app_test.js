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
const log = []; let lastWave = null, lastPluck = null;
const param = v => ({ value: v, setValueAtTime(x) { this.value = x; }, linearRampToValueAtTime(x) { this.value = x; },
  setTargetAtTime(x) { this.value = x; log.push(["glide", x]); }, cancelScheduledValues() {} });
global.window = { AudioContext: function () {
  return { currentTime: 0, state: "running", destination: {}, resume() {},
    createOscillator() { const o = { type: "", frequency: param(0), connect() {}, setPeriodicWave(w) { o.wave = w; lastWave = w; }, start() { o.started = true; log.push(["start", o.frequency.value]); }, stop() { if (!o.started) throw new Error("InvalidStateError: stop before start"); log.push(["stop"]); } }; return o; },
    createPeriodicWave(real, imag) { return { real, imag }; },
    createBiquadFilter() { return { type: "", Q: { value: 0 }, frequency: { value: 0, setTargetAtTime(x) { this.value = x; } }, connect() {} }; },
    createBuffer(ch, n, sr) { const d = new Float32Array(n); return { length: n, sampleRate: sr, getChannelData: () => d }; },
    createBufferSource() { const b = { buffer: null, connect() {}, start() { b.started = true; log.push(["pluck"]); lastPluck = b.buffer; }, stop() { if (!b.started) throw new Error("InvalidStateError: stop before start"); } }; return b; },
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
  // ---- instruments ----
  peek(`
    check("every instrument tuning is a real note between 25 Hz and 1400 Hz",
      INSTRUMENTS.every(x => x.tunings.every(([, spec]) => spec.split(" ").every(n => { const p = parseNote(n); return p.f > 25 && p.f < 1400; }))));
    check("16 instruments, from guitar to mountain dulcimer", INSTRUMENTS.length === 16);
    instId = "guitar"; tuning = 0;
    check("guitar standard: E2 82.41 · A2 110 · D3 146.83 · G3 196 · B3 246.94 · E4 329.63",
      strings().map(t => t.f.toFixed(2)).join(" ") === "82.41 110.00 146.83 196.00 246.94 329.63");
    check("strings numbered 6 → 1 across a guitar", num(0) === 6 && num(5) === 1);
    instId = "longneck"; tuning = 0;
    check("long-neck banjo open E: e4 B2 E3 G♯3 B3 (a minor third under open G)",
      strings().map(t => t.name + t.oct).join(" ") === "E4 B2 E3 G♯3 B3" && Math.abs(strings()[1].f - 123.47) < 0.01);
    instId = null;
    openPicker();
    check("picker opens on the instrument list with Chromatic ticked", document.getElementById("sheet").classList.contains("open") && els.plist.innerHTML.includes("Long-neck banjo") && els.plist.innerHTML.includes("Mountain dulcimer"));
    pickInstrument("banjo");
    check("choosing banjo shows its tunings", els.ptitle.innerHTML.startsWith("Five-string banjo") && els.plist.innerHTML.includes("Double C") && els.plist.innerHTML.includes("G modal"));
    pickTuning("banjo", 1);
    check("picking Double C closes the sheet and shows banjo · Double C", !document.getElementById("sheet").classList.contains("open") && els.instBtn.innerHTML.includes("Five-string banjo") && els.instBtn.innerHTML.includes("Double C") && document.body.classList.contains("inst"));
    check("banjo strings drawn with the short 5th string", els.strings.innerHTML.includes('y1="178"') && (els.strings.innerHTML.match(/class="s /g) || []).length === 5);
    selectString(0);
    check("tapping the 5th string plays g4 at 392.00 Hz", playing && near(sounding, 392) && els.hz.textContent === "string 5 · 392.00 Hz");
    selectString(1);
    check("tapping the 4th string moves to C3 130.81 Hz", near(sounding, 130.8128) && els.hz.textContent === "string 4 · 130.81 Hz");
    selectString(1);
    check("tapping the same string again stops it", !playing);
    check("instrument and tuning are remembered", JSON.parse(localStorage.d.tuner_v1).inst === "banjo" && JSON.parse(localStorage.d.tuner_v1).tuning === 1);
    openPicker(); check("back button closes the picker first", handleBack() === true && !document.getElementById("sheet").classList.contains("open"));
    pickTuning("guitar", 0);
    listening = true; showPitch(null);
    check("listening on guitar asks for string 6 first", els.status.innerHTML.includes("play string 6"));
    showPitch(108, 1000);
    check("108 Hz: string 5 (A2), flat — tighten", els.lhz.textContent.startsWith("string 5") && els.status.innerHTML === "flat — tighten" && els.lstrings.innerHTML.includes('class="on'));
    showPitch(112, 1100); check("112 Hz: sharp — loosen", els.status.innerHTML === "sharp — loosen");
    showPitch(110.2, 2000); showPitch(110.1, 2700);
    check("held in tune → string 5 ticked, then asks for string 6", tuned.has(1) && els.status.innerHTML.includes("next, string 6") && els.lstrings.innerHTML.includes("done"));
    lockString(5); showPitch(150, 3000);
    check("tapping a string locks onto it (150 Hz read against high E is far flat)", els.lhz.textContent.startsWith("string 1") && els.status.innerHTML === "flat — tighten");
    lockString(5); check("tap again to unlock", lock === -1);
    check("low B on a five-string bass (30.87 Hz) is heard", (p => p && Math.abs(1200 * Math.log2(p.freq / 30.87)) < 2)(detectPitch(tone(30.87, [[1, 1]], 4096), SR, 25)));
    listening = false;
    // ---- warmer sound ----
    const heard = (b, lo = 50) => (p => p && p.freq)(detectPitch(b.getChannelData(0).subarray(3000, 7096), SR, lo));
    const centsOff = (a, b) => Math.abs(1200 * Math.log2(a / b));
    pickTuning("banjo", 0); selectString(1);
    check("banjo plays a plucked string, replucked while held", log.at(-1)[0] === "pluck" && cur.v === VOICES.banjo);
    stopTone(); pickTuning("guitar", 0); selectString(0);
    check("guitar low E is a plucked string at exactly 82.41 Hz", cur.v === VOICES.guitar && centsOff(heard(lastPluck), 82.407) < 2);
    const lowE = harmonics(82.407, VOICES.guitar), pw = a => a.reduce((s, x) => s + x * x, 0);
    check("most of the low E's sound is in overtones a phone speaker can play (above 150 Hz)", pw(lowE.slice(1)) / pw(lowE) > 0.7);
    stopTone(); pickTuning("bass", 4); selectString(0);
    check("five-string bass low B (30.87 Hz) still sounds at its true pitch", centsOff(heard(lastPluck, 25), 30.868) < 3);
    stopTone(); const starts0 = log.filter(e => e[0] === "start").length; pickTuning("cello", 0); selectString(0);
    check("cello plays a sustained bowed tone, rich in overtones", cur.v === VOICES.bowed && lastWave.imag.length > 20 && near(sounding, 65.4064));
    selectString(3); check("bowed tone glides between strings without restarting", near(log.at(-1)[1], 220) && log.filter(e => e[0] === "start").length === starts0 + 1);
    stopTone();
    pickInstrument(null); check("Chromatic brings back the circle and piano", !document.body.classList.contains("inst") && els.instBtn.innerHTML.includes("Chromatic"));
  `);
  // ---- singing trainer ----
  navigator.mediaDevices.getUserMedia = () => new Promise(() => {});   // mic prompt left open: no live audio in these checks
  peek(`
    pickInstrument(null);
    toggleSing();
    check("the note button opens the singing trainer", singing && document.body.classList.contains("sing") && !listening && ex && ex.kind === "int");
    check("intervals data: major 3rd = 4 semitones, perfect 5th = 7, octave = 12", intName(4) === "major 3rd" && intName(7) === "perfect 5th" && intName(12) === "octave");
    let inRange = true;
    for (const v of Object.keys(VOICE_RANGE)) { singCfg.voice = v; singCfg.dir = "both"; singCfg.ints = INTERVALS.map(x => x[0]);
      for (let k = 0; k < 200; k++) { newExercise(); const [lo, hi] = VOICE_RANGE[v]; if (!ex.tones.every(m => m >= lo && m <= hi)) inRange = false; } }
    check("every interval, up or down, stays inside each voice's range (800 tries)", inRange);
    singCfg.voice = "alto"; singCfg.dir = "up"; singCfg.ints = [3, 4, 5, 7, 12];
    newExercise({ iv: 4, down: false, root: 57 });
    check("A3, sing a major 3rd up → target C♯4", ex.tones[1] === 61 && els.prompt.innerHTML.includes("major 3rd up") && els.psub.innerHTML.includes("A"));
    check("the answer stays hidden until you sing it", els.ladder.innerHTML.includes(">?<") && els.chips.innerHTML.includes(">?<"));
    check("the root note plays first, and the mic ignores it while it sounds", quietUntil > performance.now() && els.sstatus.innerHTML === "listen…");
    singHear(midiF(61), 1000); check("while the note is playing, your voice isn't scored", ex.done.size === 0 && holdSince === 0);
    quietUntil = 0;
    singHear(midiF(61) * Math.pow(2, -40 / 1200), 1000); check("40 cents flat: a little flat — up a touch", els.sstatus.innerHTML.startsWith("a little flat"));
    singHear(midiF(57), 1100); check("singing the root instead: too low — go up", els.sstatus.innerHTML.startsWith("too low"));
    singHear(midiF(61) * Math.pow(2, 8 / 1200), 2000); check("within 15 cents: hold it…", els.sstatus.innerHTML.startsWith("hold it") && els.sstatus.className.includes("intune"));
    singHear(midiF(61), 2700);
    check("held 0.6 s → correct, scored, answer revealed", ex.finished && singStats.right === 1 && singStats.streak === 1 && !els.ladder.innerHTML.includes(">?<") && els.sstatus.innerHTML.startsWith("✓"));
    check("your voice is drawn on the ladder", els.trail.d && els.trail.d.startsWith("M"));
    clearTimeout(nextTimer);
    newExercise({ iv: 7, down: false, root: 57 }); quietUntil = 0;
    singHear(midiF(52), 1000); singHear(midiF(52), 1700);
    check("a 5th sung an octave low still counts", ex.finished && singStats.streak === 2);
    clearTimeout(nextTimer);
    newExercise({ iv: 5, root: 57 }); skipExercise(); check("skipping resets the streak", singStats.streak === 0 && singStats.best === 2);
    clearTimeout(nextTimer);
    setDrill("chord"); newExercise({ chord: "maj", root: 50 }); quietUntil = 0;
    setDrill("int"); check("tapping Intervals turns it red and Chord tones white", els.tabInt.classList.contains("on") && !els.tabChord.classList.contains("on"));
    setDrill("chord"); check("tapping Chord tones swaps them", els.tabChord.classList.contains("on") && !els.tabInt.classList.contains("on"));
    const realOsc = ctx.createOscillator; ctx.createOscillator = () => { throw new Error("audio hiccup"); };
    setDrill("int");
    check("even if the sound fails, the tabs and question still update", els.tabInt.classList.contains("on") && !els.tabChord.classList.contains("on") && els.prompt.innerHTML.startsWith("Sing a"));
    ctx.createOscillator = realOsc; setDrill("chord");
    newExercise({ chord: "maj", root: 50 }); quietUntil = 0;
    check("D major: D3 F♯3 A3, tabs switch", ex.tones.join() === "50,54,57" && els.prompt.innerHTML.includes("major") && els.tabChord.classList.contains("on"));
    check("asks for the root first", els.chips.innerHTML.includes('class=" on"') || els.chips.innerHTML.includes('class="on"') || els.chips.innerHTML.includes(' on"'));
    singHear(midiF(50), 5000); singHear(midiF(50), 5700);
    check("root done → asks for the 3rd", ex.step === 1 && els.sstatus.innerHTML.includes("now the 3rd"));
    singHear(midiF(54), 6000); singHear(midiF(54), 6700); singHear(midiF(57), 7000); singHear(midiF(57), 7700);
    check("root, 3rd, 5th in turn → chord complete", ex.finished && ex.done.size === 3 && els.chips.innerHTML.split("done").length === 4);
    clearTimeout(nextTimer);
    newExercise({ chord: "dom7", root: 48 }); check("C7 has four notes with a ♭7", ex.tones.join() === "48,52,55,58" && els.chips.innerHTML.includes("♭"));
    clearTimeout(nextTimer);
    openSingSettings();
    check("practice settings: voices, chord types, drone option", els.plist.innerHTML.includes("Soprano") && els.plist.innerHTML.includes("dominant 7th") && els.plist.innerHTML.includes("headphones"));
    flipSing("chords", "maj"); flipSing("chords", "min");
    check("you can't untick the last chord type", singCfg.chords.join() === "min");
    setSing("voice", "bass"); closePicker(); clearTimeout(nextTimer);
    check("closing settings starts a new exercise in the new range", ex.tones.every(m => m >= 40 && m <= 60) && ex.name === "minor");
    check("practice settings are remembered", JSON.parse(localStorage.d.tuner_v1).sing.voice === "bass" && JSON.parse(localStorage.d.tuner_v1).singBest === 2);
    toggleListen(); check("switching to the tuner leaves the trainer", listening && !singing && ex === null && !document.body.classList.contains("sing"));
    toggleSing(); check("and back", singing && !listening && ex !== null); clearTimeout(nextTimer);
    check("back button leaves the trainer", handleBack() === true && !singing && ex === null);
  `);
  // ---- tunes ----
  peek(`
    check("intervals trimmed to the harmony ones: 3rds, 4th, 5th, 6ths, octave",
      INTERVALS.map(x => x[1]).join() === "minor 3rd,major 3rd,perfect 4th,perfect 5th,minor 6th,major 6th,octave");
    check("only the four carols", TUNES.map(T => T.id).join() === "rose,silent,bleak,auld");
    check("every carol has four voices of equal length", TUNES.every(T => { const L = ["S","A","T","B"].map(k => parseTune(T.voices[k]).reduce((a, n) => Math.max(a, n.t + n.d), 0)); return L.every(x => x === L[0]); }));
    check("Lo, How a Rose soprano starts C C C D C C A B♭ A G F", parseTune(TUNES[0].voices.S).slice(0, 11).map(n => tpc(n.m)).join(" ") === "C C C D C C A B♭ A G F");
    check("Silent Night soprano starts F G F D", parseTune(TUNES[1].voices.S).slice(0, 4).map(n => tpc(n.m)).join(" ") === "F G F D");
    check("each voice stays in its range", TUNES.every(T => ["S","A","T","B"].every(k => parseTune(T.voices[k]).every(n => n.m >= VOICE_RANGE[{S:"soprano",A:"alto",T:"tenor",B:"bass"}[k]][0] - 2 && n.m <= VOICE_RANGE[{S:"soprano",A:"alto",T:"tenor",B:"bass"}[k]][1] + 2))));
    singCfg.voice = "alto"; singCfg.mine = null; singCfg.tune = "rose";
    toggleSing(); setDrill("tune");
    check("Tunes tab: carol dropdown, four voice buttons, lane with all voices", els.tabTune.classList.contains("on") && !els.tabInt.classList.contains("on") &&
      els.tuneBtn.innerHTML.includes("Lo, How a Rose") && (els.voices.innerHTML.match(/vchip/g) || []).length === 4 && els.lane.innerHTML.includes("#4f6475") && els.lane.innerHTML.includes('class="nb'));
    check("your part defaults from your voice: alto", tune.mine === "A" && els.psub.innerHTML.includes("alto") && els.voices.innerHTML.includes("mine"));
    openTunePicker(); check("carol menu lists the four with a tick on the current one", ["Lo, How a Rose", "Silent Night", "Bleak Midwinter", "Auld Lang Syne"].every(n => els.plist.innerHTML.includes(n)) && (els.plist.innerHTML.match(/✓/g) || []).length === 1);
    pickTune("silent"); check("picking a carol loads it", tune.T.id === "silent" && els.tuneBtn.innerHTML.includes("Silent Night") && !els.sheet.classList.contains("open"));
    let n0 = log.filter(e => e[0] === "start").length;
    toggleVoice("T"); check("paused: muting tenor plays the chord of the other three", !singCfg.hear.T && log.filter(e => e[0] === "start").length - n0 === 3 && els.voices.innerHTML.match(/vchip [^"]*/g).filter(c => c.includes("on")).length === 3);
    n0 = log.filter(e => e[0] === "start").length;
    toggleVoice("S"); toggleVoice("A"); toggleVoice("B");
    check("muting one by one: the chord thins out, then silence", log.filter(e => e[0] === "start").length - n0 === 2 + 1 + 0);
    toggleVoice("S"); toggleVoice("A"); toggleVoice("T"); toggleVoice("B");
    const starts = log.filter(e => e[0] === "start").length;
    startTune();
    const total = ["S","A","T","B"].reduce((a, k) => a + tune.v[k].length, 0);
    check("▶ sing schedules your first note and all four voices", log.filter(e => e[0] === "start").length - starts === 1 + total && els.playBtn.innerHTML.includes("<span>stop</span>"));
    toggleVoice("B"); check("muting bass while playing turns its volume to 0", tuneGains.B.gain.value === 0);
    toggleVoice("B"); check("and back on", tuneGains.B.gain.value === 1 && tuneGains.A.gain.value === 0.45);
    tuneStep(-1.2, null); check("count-in shows your first note", els.sstatus.innerHTML.startsWith("your first note"));
    const at = st => tune.sung.find(n => st >= n.t && st < n.t + n.d);
    for (let st = 0; st < tune.end + 0.5; st += 0.05) { const n = at(st); tuneStep(st, n ? midiF(n.m) * Math.pow(2, 12 / 1200) : null); }
    check("singing every alto note (12 cents sharp) scores 100%", tune.done && tune.hit === tune.sung.length && els.sstatus.innerHTML.includes("100%"));
    check("best score is remembered per carol and part", singCfg.tuneBest["silent:A"] === 100);
    startTune(); for (let st = 0; st < tune.end + 0.5; st += 0.05) tuneStep(st, null);
    check("silence scores nothing", tune.done && tune.hit === 0 && els.sstatus.innerHTML.includes("try it slower"));
    startTune(); for (let st = 0; st < tune.end + 0.5; st += 0.05) { const sn = tune.v.S.find(n => st >= n.t && st < n.t + n.d); tuneStep(st, sn ? midiF(sn.m) : null); }
    check("singing the soprano instead of the alto doesn't count", tune.hit < tune.sung.length * 0.5);
    startTune(); for (let st = 0; st < tune.end + 0.5; st += 0.05) { const n = at(st); tuneStep(st, n ? midiF(n.m - 12) : null); }
    check("an octave low still counts", tune.hit === tune.sung.length);
    startTune(); tuneStep(3, midiF(at(3).m) * Math.pow(2, -80 / 1200));
    check("live feedback: flat — up a little", els.sstatus.innerHTML.startsWith("flat"));
    singAgain(); check("■ stop pauses where you were", tune.start === null && tune.pos > 2.9 && els.playBtn.innerHTML.includes("<span>from here</span>"));
    startTune(); check("▶ from here skips the notes before it", tune.sung.filter(n => n.result === "skip").length > 0); singAgain();
    skipExercise(); check("⟲ from the top rewinds", tune.pos === 0 && els.playBtn.innerHTML.includes("<span>sing</span>"));
    setSing("mine", "B"); closePicker();
    check("choosing bass: you sing bass, scored on the bass line", tune.mine === "B" && tune.sung === tune.v.B && els.psub.innerHTML.includes("bass"));
    setSing("mine", "listen"); closePicker();
    check("just listen: nothing scored, all four voices play", tune.mine === null && els.playBtn.innerHTML.includes("<span>play</span>") && !els.lane.innerHTML.includes('class="nb'));
    openSingSettings(); check("tune settings: your part and tempo, no drone", els.plist.innerHTML.includes("just listen") && els.plist.innerHTML.includes("Tenor") && els.plist.innerHTML.includes("slow") && !els.plist.innerHTML.includes("keep the drone"));
    setSing("mine", "A");
    closePicker(); setDrill("int");
    check("back to Intervals hides the lane", !els.singView.classList.contains("tunes") && ex && ex.kind === "int");
    setMode("tone");
  `);
  // ---- Standard edition: the same page with instruments locked ----
  localStorage.d.tuner_v1 = JSON.stringify({ inst: "banjo", tuning: 1 });
  const std = js.replace('const EDITION = "pro";', 'const EDITION = "standard";');
  check("the page has the edition switch the Standard build swaps", std !== js);
  (function () { eval(std + `
    check("Standard ignores a saved Pro instrument and starts chromatic", instId === null && !document.body.classList.contains("inst"));
    openPicker();
    check("Standard shows instruments locked with a Pro tag", els.plist.innerHTML.includes("Tonus Pro") && els.plist.innerHTML.includes('class="tag">pro') && els.plist.innerHTML.includes("locked"));
    pickInstrument("guitar"); pickTuning("guitar", 0);
    check("tapping a locked instrument does nothing", instId === null && !els.ptitle.innerHTML.startsWith("Guitar"));
    selectNote(0); check("Standard still plays chromatic tones", playing && near(sounding, 261.6256)); stopTone();
    closePicker(); toggleSing(); check("Standard: the singing trainer is a Pro feature", !singing && els.plist.innerHTML.includes("Tonus Pro"));
  `); })();
  process.exit(failures ? 1 : 0);
})();

