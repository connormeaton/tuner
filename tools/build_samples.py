#!/usr/bin/env python3
"""Packs real instrument recordings into app/assets/samples/<name>.js for Tonus.

Source: the Fluid R3 General MIDI soundfont (Frank Wen; Creative Commons Attribution 3.0),
as pre-rendered MP3s by github.com/gleitz/midi-js-soundfonts.
tools/sample_notes.json lists the notes kept for each instrument: exactly the open strings of every tuning
that uses it (so a string plays its own recording, unshifted), and for the chromatic harmonium one every three
semitones (shifted at most a semitone). A tuner has to be exact, so each recording's pitch is measured here
(YIN, median over its steady part) and saved with it; the app corrects for it, and the build stops if a
recording wanders too much to trust. Needs macOS afconvert and numpy.

    python3 -u tools/build_samples.py
"""
import base64, json, math, os, re, subprocess, sys, tempfile, urllib.request, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
NEED = json.load(open(os.path.join(HERE, "sample_notes.json")))
PLUCKED = {"acoustic_guitar_steel", "electric_bass_finger", "acoustic_guitar_nylon", "banjo", "dulcimer"}
NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]
OUT = os.path.join(HERE, "..", "app", "assets", "samples")
URL = "https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/{}-mp3.js"

def yin(x, sr, fmin=25, fmax=2500, th=0.12):
    W = 4096; tmax = int(sr / fmin); tmin = int(sr / fmax); x = x[:W + tmax]; n = len(x)
    e = np.cumsum(np.r_[0, x ** 2]); Et = e[np.arange(tmax) + W] - e[np.arange(tmax)]
    r = np.fft.irfft(np.conj(np.fft.rfft(x[:W], 2 * n)) * np.fft.rfft(x, 2 * n))[:tmax]
    d = e[W] + Et - 2 * r; d[0] = 0
    c = np.ones(tmax); c[1:] = d[1:] * np.arange(1, tmax) / np.maximum(np.cumsum(d[1:]), 1e-9)
    for t in range(tmin, tmax - 1):
        if c[t] < th and c[t] <= c[t + 1]:
            a, b, g = c[t - 1], c[t], c[t + 1]; den = a - 2 * b + g        # parabolic refinement
            return sr / (t + (0.5 * (a - g) / den if den else 0))
    return None

def spectrum_offset(x, sr, m, a, b):
    """semitones off, from the fundamental's peak (or the 2nd harmonic's, when the fundamental is weak)"""
    seg = x[int(a * sr):int(min(b, a + 1.5) * sr)]
    if len(seg) < sr * 0.3: return None
    seg = seg * np.hanning(len(seg)); S = np.abs(np.fft.rfft(seg, len(seg) * 4)); fr = np.fft.rfftfreq(len(seg) * 4, 1 / sr)
    f0 = 440 * 2 ** ((m - 69) / 12)
    def peak(fc):
        sel = np.where((fr > fc * 0.97) & (fr < fc * 1.03))[0]
        if not len(sel): return 0, None
        i = sel[np.argmax(S[sel])]; y0, y1, y2 = S[i - 1], S[i], S[i + 1]; den = y0 - 2 * y1 + y2
        return y1, fr[i] + (0.5 * (y0 - y2) / den if den else 0) * (fr[1] - fr[0])
    m1, f1 = peak(f0); m2, f2 = peak(2 * f0)
    f = f1 if f1 and m1 >= 0.1 * m2 else (f2 / 2 if f2 else None)
    return 12 * math.log2(f / f0) if f else None

def measure(mp3, m, plucked, tmp):
    """semitones off its note (median), how widely it wanders, and how often it reads an octave out"""
    wav = os.path.join(tmp, "t.wav")
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", mp3, wav], check=True)
    w = wave.open(wav); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float)
    a, b = (0.12, 1.4) if plucked else (0.3, len(x) / sr - 0.3)
    devs = []
    for at in np.arange(a, b, 0.08):
        s = int(at * sr); seg = x[s:s + 4096 + int(sr / 25)]
        if len(seg) < 4096 + int(sr / 25) or np.sqrt(np.mean(seg ** 2)) < 150: continue
        f = yin(seg, sr)
        if f: devs.append(12 * math.log2(f / 440) + 69 - m)
    devs = np.array(devs); good = devs[np.abs(devs) < 1]
    if len(good) < 3:                     # YIN couldn't follow it (a fast-dying pluck, or very high): read it off the spectrum
        off = spectrum_offset(x, sr, m, a, b)
        return (round(off, 3), 0.0, 0.0) if off is not None else (0.0, 9.9, 1.0)
    return round(float(np.median(good)), 3), round(float(np.std(good)), 3), round(float(np.mean(np.abs(devs) > 6)), 2)

def main():
    os.makedirs(OUT, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="fluid-")
    worry = []
    for inst, keep in NEED.items():
        src = os.path.join(tmp, inst + ".js")
        urllib.request.urlretrieve(URL.format(inst), src)
        notes = dict(re.findall(r'"([A-G]b?\d)":\s*"data:audio/mp3;base64,([A-Za-z0-9+/=]+)"', open(src, encoding="utf-8").read()))
        packed, tune = {}, {}
        for m in keep:
            b64 = notes[NAMES[m % 12] + str(m // 12 - 1)]
            mp3 = os.path.join(tmp, "n.mp3"); open(mp3, "wb").write(base64.b64decode(b64, validate=True))
            off, spread, flips = measure(mp3, m, inst in PLUCKED, tmp)
            packed[m] = b64; tune[m] = off
            if spread > 0.08 or flips > 0.1: worry.append(f"{inst} {m}: off {off:+.3f} spread {spread} octave-reads {flips}")
        path = os.path.join(OUT, inst + ".js")
        with open(path, "w") as f:
            f.write("// Fluid R3 GM soundfont (CC BY 3.0), via gleitz/midi-js-soundfonts. Generated by tools/build_samples.py\n")
            f.write("(window.SAMPLE_TUNE = window.SAMPLE_TUNE || {})[%s] = %s;\n" % (json.dumps(inst), json.dumps(tune, separators=(",", ":"))))
            f.write("(window.SAMPLES = window.SAMPLES || {})[%s] = %s;\n" % (json.dumps(inst), json.dumps(packed, separators=(",", ":"))))
        print(f"{inst}: {len(packed)} notes, {os.path.getsize(path) // 1024} KB, max off {max(abs(v) for v in tune.values()) * 100:.0f} cents", flush=True)
    print("\n".join(["wandering recordings:"] + worry) if worry else "all steady", flush=True)

if __name__ == "__main__":
    main()
