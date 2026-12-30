#!/usr/bin/env python3
"""Builds SONORA's sampled instruments from the MIT/CC0 licensed MuseScore_General_HQ SoundFont.

Every instrument becomes ONE mp3 "sprite" (all key zones laid end to end) plus zone metadata.
A single-sample sync pulse sits at PULSE seconds: MP3 decoders disagree about encoder delay, so the
app finds the pulse after decoding and measures every offset from it (see sampleBank.ts).

usage: build_samples.py <MuseScore_General_Full.sf2> <out-dir> <manifest.json> [instrument ...]

Many keyboards come from recordings of their own instead. Put these next to each other and name the folder in KEYS_SRC:
  epianos     https://github.com/sfzinstruments/GregSullivan.E-Pianos   (CC BY 3.0)
  rhodes      https://github.com/sfzinstruments/jlearman.jRhodes3d      (CC BY 4.0)
  upright     https://github.com/freepats/upright-piano-KW              (CC0)
  salamander  one folder per velocity layer, v1, v3, v5, v10, v12, v15 and v16: the `audio` folders of the npm packages
              @audio-samples/piano-velocity1, 3, 5 and so on            (CC BY 3.0)
  sf1         one folder per SoundFont: the `instruments` folder of a version of the npm package @sf1/soundfonts
              ydp-grand-piano 1.38.0 (CC BY 3.0); CC0: freepats-piano-fb 1.55.0, freepats-church-organ 1.59.0,
              freepats-percussive-organ 1.61.0, freepats-rock-organ 1.62.0, freepats-fm-piano-1 1.64.0, freepats-fm-piano-2 1.65.0
"""
import json, os, re, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.signal import resample_poly, lfilter, butter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sf2 import SF2

SR = 44100
PULSE = 0.05       # seconds: position of the sync pulse
HEAD = 0.25        # seconds: first zone starts here
GAP = 0.07         # seconds of silence between zones

SF_PATH = sys.argv[1] if len(sys.argv) > 1 else ''
_sf = None
def sf():
    global _sf
    if _sf is None: _sf = SF2(SF_PATH)
    return _sf

def to44(x, sr):
    sr = int(round(sr / 50.0) * 50)
    if sr == SR: return x
    from math import gcd
    g = gcd(SR, sr); return resample_poly(x, SR // g, sr // g, axis=0)

def kweight(x):
    b1, a1 = [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]
    b2, a2 = [1.0, -2.0, 1.0], [1, -1.99004745483398, 0.99007225036621]
    return lfilter(b2, a2, lfilter(b1, a1, x, axis=0), axis=0)

def loudness(x, start=0.0, dur=0.5):
    """K-weighted level (dB) of the part a listener hears as "the note"."""
    a = int(start * SR); seg = x[a:a + int(dur * SR)]
    if len(seg) < 200: seg = x
    k = kweight(seg if seg.ndim == 2 else seg[:, None])
    return 10 * np.log10(np.mean(np.sum(k * k, axis=1)) + 1e-12)

def pitch(x, root):
    """fundamental in Hz close to MIDI `root`, by interpolated autocorrelation"""
    m = x.mean(axis=1) if x.ndim == 2 else x
    a = int(0.12 * SR); seg = m[a:a + int(0.9 * SR)]
    if len(seg) < 4000: seg = m[int(0.02*SR):]
    f0 = 440 * 2 ** ((root - 69) / 12)
    b, c = butter(2, min(0.95, max(f0 * 6, 900) / (SR / 2))); seg = lfilter(b, c, seg)
    n = len(seg); F = np.fft.rfft(seg * np.hanning(n), 4 * n); ac = np.fft.irfft(np.abs(F) ** 2)[: n]
    w = np.fft.irfft(np.abs(np.fft.rfft(np.hanning(n), 4 * n)) ** 2)[: n]; ac = ac / np.maximum(w, w[0] * 1e-3)
    # use several periods for precision
    best = None
    for mult in (1, 2, 4, 8):
        P = mult * SR / (best or f0); tol = 0.045 / (1 if best is None else mult * 1.5)
        lo, hi = int(P * (1 - tol)), int(P * (1 + tol)) + 2
        if hi >= n * 0.7: break
        i = lo + int(np.argmax(ac[lo:hi]))
        if i <= 0 or i + 1 >= n: break
        y0, y1, y2 = ac[i - 1], ac[i], ac[i + 1]; d = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) + 1e-20)
        best = mult * SR / (i + float(np.clip(d, -1, 1)))
    return best or f0

def pitch_high(x, root):
    """the same for the top keys, whose few periods are easier to read from the strongest line of the spectrum"""
    m = x.mean(axis=1)[int(0.01 * SR):int(0.5 * SR)]; n = 1 << 19; F = np.abs(np.fft.rfft(m * np.hanning(len(m)), n)); f0 = 440 * 2 ** ((root - 69) / 12)
    a, b = int(f0 * 2 ** (-60 / 1200) * n / SR), int(f0 * 2 ** (60 / 1200) * n / SR); return (a + int(np.argmax(F[a:b]))) * SR / n

def preset_zones(bank, prog, vel=100, match=None):
    s = sf(); idx = next(i for b, p, n, i in s.presets() if (b, p) == (bank, prog))
    out, seen = [], set()
    for z in s.zones(idx):
        if not (z['velRange'][0] <= vel <= z['velRange'][1]): continue
        sm = s.sample(z['sampleID'])
        if match and not match(sm['name'], z): continue
        if sm['type'] == 2: continue                       # right halves come along with their left partner
        key = (z['sampleID'], z['keyRange'])
        if key in seen: continue
        seen.add(key); out.append((z, sm))
    return out

def load(z, sm, stereo):
    s = sf()
    so = z.get('startAddrsOffset', 0) + 32768 * z.get('startAddrsCoarseOffset', 0)
    lo = z.get('startloopAddrsOffset', 0) + 32768 * z.get('startloopAddrsCoarseOffset', 0)
    le = z.get('endloopAddrsOffset', 0) + 32768 * z.get('endloopAddrsCoarseOffset', 0)
    a = sm['start'] + so; L = s.pcm(a, sm['end'])
    if sm['type'] == 4 and stereo:
        r = s.sample(sm['link']); R = s.pcm(r['start'] + so, r['end']); n = min(len(L), len(R)); x = np.stack([L[:n], R[:n]], 1)
    elif sm['type'] == 4:
        r = s.sample(sm['link']); R = s.pcm(r['start'] + so, r['end']); n = min(len(L), len(R)); x = ((L[:n] + R[:n]) / 2)[:, None]
    else: x = L[:, None]
    loop = None
    if z.get('sampleModes', 0) & 1:
        loop = ((sm['ls'] + lo - a) / sm['sr'], (sm['le'] + le - a) / sm['sr'])
    return to44(x, sm['sr']), loop

def files(lay):
    """(root key, tune correction, path) for every recording named by a layer's `files`"""
    src = os.environ.get('KEYS_SRC', ''); out = []
    folder = os.path.join(src, lay['files'])
    for f in sorted(os.listdir(folder)):
        m = lay['named'](f)
        if m is not None and (not lay.get('roots') or m in lay['roots']): out.append((m, os.path.join(folder, f)))
    return out

def read_audio(path, stereo):
    ch = 2 if stereo else 1
    raw = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', path, '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, '<f4').reshape(-1, ch).astype(float)

def sf1(lay):
    """(root key, sample info) for every key of an sf1 instrument at the layer's velocity; two one-sided samples make one stereo note"""
    folder = os.path.join(os.environ.get('KEYS_SRC', ''), 'sf1', os.path.dirname(lay['sf1'])); name = os.path.basename(lay['sf1'])
    info = json.load(open(os.path.join(folder, name + '.json'))); vel = lay.get('vel', 100); notes = {}
    for z in info['zones']:
        if z['velocityRange'][0] <= vel <= z['velocityRange'][1]: notes.setdefault(z['rootKey'], []).append(z)
    out = []
    for root, zs in sorted(notes.items()):
        if lay.get('roots') and root not in lay['roots']: continue
        zs = sorted(zs, key=lambda z: z['generators'].get('pan', 0))[: (2 if len(zs) > 1 else 1)]; sm = info['samples'][zs[0]['sample']]
        loop = (sm['loopStart'] / sm['sampleRate'], sm['loopEnd'] / sm['sampleRate']) if zs[0]['loop'] != 'none' else None
        out.append((root, dict(root=root, corr=0, name=sm['name'], sf1=(os.path.join(folder, name + '.sf3'), [info['samples'][z['sample']] for z in zs]), loop=loop, tuned=lay.get('tuned', False))))
    return out

def read_sf1(sm, stereo):
    path, parts = sm['sf1']; chans = []
    with open(path, 'rb') as f:
        for p in parts:
            f.seek(p['offset']); raw = f.read(p['length'])
            pcm = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', '-', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-'], input=raw, capture_output=True, check=True).stdout
            chans.append(np.frombuffer(pcm, '<f4').astype(float))
    n = min(map(len, chans)); x = np.stack([c[:n] for c in chans], 1)
    return (x if stereo else x.mean(axis=1, keepdims=True)), sm['loop']

def trim_onset(x, loop, db=-46, pre=0.0015):
    env = np.abs(x).max(axis=1); th = env.max() * 10 ** (db / 20); i = int(np.argmax(env > th)); i = max(0, i - int(pre * SR))
    x = x[i:].copy(); n = int(0.0012 * SR); x[:n] *= np.linspace(0, 1, n)[:, None]
    return x, (None if loop is None else (loop[0] - i / SR, loop[1] - i / SR))

def xfade_loop(x, a, b, c, power):
    """bake a crossfade so that x[b-] flows into x[a]"""
    a, b, c = int(a * SR), int(b * SR), int(c * SR); c = min(c, a, (b - a) // 2); x = x[:b].copy()
    t = np.linspace(0, 1, c)[:, None]
    fo, fi = (np.cos(t * np.pi / 2), np.sin(t * np.pi / 2)) if power else (1 - t, t)
    x[b - c:b] = x[b - c:b] * fo + x[a - c:a] * fi
    return x, (a / SR, b / SR)

def unroll(x, loop, minlen=0.45, tail=0.05):
    """repeat short loops so that codec noise and rounding never repeat at an audible rate"""
    a, b = loop; period = b - a; k = max(1, int(np.ceil(minlen / period)))
    n0 = int(round(a * SR)); total = int((a + period * k + tail) * SR); t = np.arange(total) / SR
    src = np.where(t < b, t, a + np.mod(t - a, period)); pos = src * SR
    i = np.clip(pos.astype(int), 0, len(x) - 2); f = (pos - i)[:, None]
    y = x[i] * (1 - f) + x[i + 1] * f; y[:n0] = x[:n0]
    return y, (a, a + period * k)

def body_loop(x, a, b, root, c=0.12):
    """cut a long pluck: find the loop end that best matches the material before `a`, then crossfade"""
    n = int(c * SR); ia, ib = int(a * SR), int(b * SR); m = x.mean(axis=1); ref = m[ia - n:ia]; per = int(SR / (440 * 2 ** ((root - 69) / 12))) + 2
    span = range(ib - per * 3, ib + per * 3); best = max(span, key=lambda e: float(np.dot(m[e - n:e], ref) / (np.linalg.norm(m[e - n:e]) * np.linalg.norm(ref) + 1e-9)))
    g = np.linalg.norm(m[best - n:best]) / (np.linalg.norm(ref) + 1e-9)                # match the level across the seam
    y = x[:best].copy(); t = np.linspace(0, 1, n)[:, None]; y[best - n:best] = y[best - n:best] * (1 - t) + x[ia - n:ia] * g * t
    y[ia:best] *= np.exp(np.linspace(0, -np.log(g), best - ia))[:, None]                 # flatten the loop so it does not pump
    y = np.concatenate([y, y[ia:ia + int(0.05 * SR)]]); return y, (a, best / SR)

def decay_rate(x, upto):
    """natural decay in dB/s over the second half of the recorded part"""
    n = int(upto * SR); h = int(0.05 * SR); e = np.sqrt(np.convolve((x[:n] ** 2).mean(axis=1), np.ones(h) / h, 'valid')[::h] + 1e-12)
    if len(e) < 6: return 12.0
    s = len(e) // 3; y = 20 * np.log10(e[s:]); t = np.arange(len(y)) * h / SR
    return float(np.clip(-np.polyfit(t, y, 1)[0], 3.0, 40.0))

def held(x, loop, ratio, secs):
    """`secs` of a looped recording played `ratio` times as fast"""
    up = resample_poly(x, 4, 1, axis=0); a, b = loop; t = np.arange(int(secs * SR)) * ratio / SR
    pos = np.where(t < b, t, a + np.mod(t - a, b - a)) * SR * 4; i = np.clip(pos.astype(int), 0, len(up) - 2); f = (pos - i)[:, None]
    return up[i] * (1 - f) + up[i + 1] * f

def reed(key, secs):
    """a rank of trumpet pipes: strong upper partials, a slow start and the small unrest of the wind; every ear hears its own pipe"""
    f0 = 440 * 2 ** ((key - 69) / 12); n = int(secs * SR); t = np.arange(n) / SR; out = np.zeros((n, 2)); rng = np.random.default_rng(key)
    for c, cents in enumerate((-3.5, 3.5)):
        wander = np.interp(t, np.arange(0, secs + 1, 0.23), rng.normal(0, 0.9, len(np.arange(0, secs + 1, 0.23)))) + cents
        phase = 2 * np.pi * np.cumsum(f0 * 2 ** (wander / 1200)) / SR
        for h in range(1, int(min(48, 11000 / f0)) + 1):
            f = f0 * h; amp = h ** -0.25 * np.exp(-f / 2300) * (1 + 0.9 * np.exp(-((f - 1350) / 600) ** 2))
            start = 1 - np.exp(-t / (0.018 + 0.05 * min(1, h / 10)))
            out[:, c] += amp * start * np.sin(h * phase + rng.uniform(0, 2 * np.pi))
    return out

def tutti(spec):
    """the full organ of a cathedral: the recorded principal chorus, a second organ an octave below it, and reeds"""
    level = lambda x, db: x * 10 ** ((db - loudness(x, 0.8, 1.0)) / 20)
    pipes = {root: read_sf1(sm, True) for root, sm in sf1(dict(sf1='freepats-church-organ/church-organ-emulat'))}
    chorus = {z.get('overridingRootKey') or sm['root']: (load(z, sm, False), -z.get('fineTune', 0) - sm['corr']) for z, sm in preset_zones(0, 19)}
    near = lambda bank, key: min(bank, key=lambda r: (abs(r - key), r)); out = []; secs = 6.6
    for root in spec['roots']:
        def rank(key):
            r = near(pipes, key); x, loop = pipes[r]; return held(x, loop, 2 ** ((key - r) / 12), secs)
        def plenum(key):
            r = near(chorus, key); (x, loop), cents = chorus[r]
            return np.concatenate([held(x, loop, 2 ** ((key - r) / 12 - (cents + d) / 1200), secs) for d in (-4, 4)], 1)
        x = level(plenum(root), 0) + level(rank(root - 12), -3) + level(rank(root), -5) + level(plenum(root + 12), -9)
        x += level(reed(root, secs), -4) + level(reed(root - 12, secs), -8)
        t = np.arange(len(x)) / SR; x *= np.minimum(1, t / 0.03)[:, None]
        x, loop = xfade_loop(x, 2.2, 6.4, 1.1, True); x = np.concatenate([x, x[int(loop[0] * SR):int(loop[0] * SR) + int(0.05 * SR)]])
        out.append(dict(root=root, x=x, loop=loop, ld=0.0, tune=0.0, name='tutti'))
    return out

def felt(x, root):
    """a strip of felt between hammer and string: the upper partials are gone, and the action of the piano can be heard"""
    f0 = 440 * 2 ** ((root - 69) / 12); peak = np.abs(x).max()
    x = lfilter(*butter(2, min(6000, 900 + 3.2 * f0), fs=SR), x, axis=0); x *= peak / np.abs(x).max()
    rng = np.random.default_rng(root); n = min(len(x), int(0.16 * SR)); t = np.arange(n) / SR; noise = rng.normal(size=n)
    brush = lfilter(*butter(2, (500, 2600), 'bandpass', fs=SR), noise) * np.minimum(1, t / 0.004) * np.exp(-t / 0.028)
    thump = np.sin(2 * np.pi * (74 + 26 * np.exp(-t / 0.02)) * t) * np.minimum(1, t / 0.003) * np.exp(-t / 0.035)
    x[:n] += (0.05 * peak * brush / np.abs(brush).max() + 0.085 * peak * thump)[:, None]
    return x

def melodic(spec):
    layers = []
    for lay in spec['layers']:
        if 'files' in lay:
            zs = [(dict(overridingRootKey=root), dict(root=root, corr=0, name=os.path.basename(path), path=path)) for root, path in files(lay)]
        elif 'sf1' in lay: zs = [(dict(overridingRootKey=root), sm) for root, sm in sf1(lay)]
        elif spec['kind'] == 'tutti': zs = []
        else: zs = preset_zones(*lay.get('preset', spec.get('preset')), vel=lay.get('vel', 100), match=lay.get('match'))
        byroot = {}
        for z, sm in zs:
            root = z.get('overridingRootKey') or sm['root']
            if lay.get('roots') and root not in lay['roots']: continue
            byroot.setdefault(root, (z, sm))
        roots = sorted(byroot); outz = tutti(spec) if spec['kind'] == 'tutti' else []
        for ri, root in enumerate(roots):
            z, sm = byroot[root]; stereo = spec.get('stereo', False)
            x, loop = (read_audio(sm['path'], stereo), None) if 'path' in sm else read_sf1(sm, stereo) if 'sf1' in sm else load(z, sm, stereo)
            if spec.get('mode') != 'keepstart': x, loop = trim_onset(x, loop)
            if spec.get('felt'): x = felt(x, root)
            kind = spec['kind']; ld = 0.0
            if kind == 'oneshot':
                L = spec['length'](root); n = min(len(x), int(L * SR)); x = x[:n].copy(); f = int(min(spec.get('fade', 1.2), n / SR * 0.5) * SR)
                x[n - f:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f)))[:, None]; loop = None
            elif kind == 'ring':                               # bells and bars: let the loop ring out the way the SoundFont's envelope says
                L = spec['length'](root); n = int(L * SR); T = 2 ** (z.get('decayVolEnv', -12000) / 1200)
                if loop:
                    a, b = loop; t = np.arange(n) / SR; src = np.where(t < b, t, a + np.mod(t - a, b - a)) * SR
                    i = np.clip(src.astype(int), 0, len(x) - 2); f = (src - i)[:, None]; x = x[i] * (1 - f) + x[i + 1] * f
                else: x = x[:n].copy()
                if T > 0.05: x *= 10 ** (-5 * np.arange(len(x)) / SR / T)[:, None]
                f = int(min(1.0, len(x) / SR * 0.4) * SR); x[-f:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f)))[:, None]; loop = None
            elif kind == 'pluck':
                if loop is None or loop[0] < 0.05:
                    n = len(x); f = int(min(0.25, n / SR * 0.4) * SR); x[n - f:] *= np.linspace(1, 0, f)[:, None]; loop = None
                else:
                    ld = decay_rate(x, loop[0]); bl = spec.get('body')
                    if bl and loop[0] > bl[1] + 0.4: x, loop = body_loop(x, bl[0], bl[1], root)
                    else: x, loop = unroll(x, loop)
            elif kind == 'sustain':
                if spec.get('looplen'):
                    a, b = loop; a = max(a if a < spec['looplen'][0] else spec['looplen'][0], 0.45); b2 = min(b, a + spec['looplen'][1])
                    x, loop = xfade_loop(x, a, b2, spec.get('xf', 0.35), True); x = np.concatenate([x, x[int(loop[0] * SR):int(loop[0] * SR) + int(0.05 * SR)]])
                else: x, loop = unroll(x, loop, spec.get('minloop', 0.6))
            tune = -(sm['corr'] + z.get('fineTune', 0) + 100 * z.get('coarseTune', 0))   # the SoundFont's own correction (checked against pitch())
            own = 'path' in sm or 'sf1' in sm and not sm['tuned']
            if own: tune = 1200 * np.log2((pitch if root < 90 else pitch_high)(x, root) / (440 * 2 ** ((root - 69) / 12)))   # as played: recordings carry no correction
            if own and root < 45: tune = float(np.clip(tune, -12, 12))                # stiff bass strings mislead the measurement
            outz.append(dict(root=root, x=x, loop=loop, ld=ld, tune=float(tune), name=sm['name']))
        for i, o in enumerate(outz):
            o['lo'] = 0 if i == 0 else (outz[i - 1]['root'] + o['root']) // 2 + 1
            o['hi'] = 127 if i == len(outz) - 1 else (o['root'] + outz[i + 1]['root']) // 2
            o['vlo'], o['vhi'] = lay.get('range', (0, 127))
        layers.append(outz)
    zones = [o for l in layers for o in l]
    # level: even out keys (keep a little of the natural slope), store hot audio + make-up gain
    for lay in layers:
        lv = np.array([loudness(o['x'], 0.25 if spec['kind'] in ('sustain', 'tutti') else 0.0, 0.5) for o in lay]); r = np.array([o['root'] for o in lay])
        trend = np.polyval(np.polyfit(r, lv, 1), r) if len(r) > 2 else lv
        for o, l, t in zip(lay, lv, trend): o['want'] = float(np.clip(0.35 * (l - lv.mean()) * 0 + 0.25 * (t - trend.mean()), -3, 3)); o['level'] = float(l)
    return zones

DRUMS = {  # name -> (preset, key, max seconds)
 'kick-std': ((128, 0), 36, 1.0), 'kick-power': ((128, 16), 36, 1.2), 'kick-power2': ((128, 16), 35, 1.2), 'kick-room': ((128, 8), 36, 1.2), 'kick-jazz': ((128, 32), 36, 1.0),
 'snare-std': ((128, 0), 38, 1.0), 'snare-std2': ((128, 0), 40, 1.0), 'snare-power': ((128, 16), 38, 1.4), 'snare-power2': ((128, 16), 40, 1.3), 'snare-room': ((128, 8), 38, 1.4),
 'snare-jazz': ((128, 32), 38, 1.0), 'brush-tap': ((128, 40), 38, 1.0), 'brush-slap': ((128, 40), 39, 1.0), 'brush-swirl': ((128, 40), 40, 1.0),
 'rim': ((128, 0), 37, 0.6), 'clap': ((128, 0), 39, 0.6),
 'hat-closed': ((128, 0), 42, 0.7), 'hat-pedal': ((128, 0), 44, 0.5), 'hat-open': ((128, 0), 46, 2.4),
 'tom-floor2': ((128, 0), 41, 1.0), 'tom-floor': ((128, 0), 43, 1.0), 'tom-low': ((128, 0), 45, 1.2), 'tom-mid': ((128, 0), 47, 1.1), 'tom-himid': ((128, 0), 48, 1.0), 'tom-high': ((128, 0), 50, 1.0),
 'ptom-floor': ((128, 16), 41, 1.7), 'ptom-low': ((128, 16), 45, 1.4), 'ptom-mid': ((128, 16), 47, 1.1), 'ptom-high': ((128, 16), 48, 1.0),
 'crash1': ((128, 0), 49, 4.2), 'crash2': ((128, 0), 57, 3.6), 'ride': ((128, 0), 51, 2.6), 'ride2': ((128, 0), 59, 2.6), 'ride-bell': ((128, 0), 53, 2.6), 'splash': ((128, 0), 55, 2.0), 'china': ((128, 0), 52, 2.6),
 'tambourine': ((128, 0), 54, 0.6), 'cowbell': ((128, 0), 56, 0.5), 'cabasa': ((128, 0), 69, 0.3), 'maracas': ((128, 0), 70, 0.2), 'clave': ((128, 0), 75, 0.2), 'woodblock': ((128, 0), 76, 0.4), 'triangle': ((128, 0), 81, 1.6),
 'conga-high': ((128, 0), 63, 0.8), 'conga-low': ((128, 0), 64, 0.8), 'bongo-high': ((128, 0), 60, 0.6), 'bongo-low': ((128, 0), 61, 0.6),
}
DRUMS_EXTRA = {  # the second drum sprite: more cymbals and two electronic drums -> (preset, key, max seconds, velocity, low cut)
 'crash-18': ((128, 48), 57, 3.4, 118), 'crash-20': ((128, 58), 72, 5.2, 90, 560), 'crash-half': ((128, 58), 74, 3.2, 118), 'crash-choke': ((128, 58), 79, 0.9, 118),
 'kick-electronic': ((128, 24), 36, 0.8, 118), 'snare-electronic': ((128, 24), 38, 0.8, 118),
}
DRUMS_GEAR = {  # cymbals and percussion that can be added to any kit, loaded only when somebody does
 'cym-smash': ((128, 58), 89, 3.6, 118), 'cym-zing': ((128, 58), 91, 2.0, 118), 'cym-roll': ((128, 58), 93, 4.6, 118), 'cym-bell': ((128, 58), 84, 2.6, 118),
 'cym-concert': ((128, 48), 59, 4.4, 118), 'cym-reverse': ((0, 119), 60, 3.0, 118),
 'agogo-high': ((128, 0), 67, 0.8), 'agogo-low': ((128, 0), 68, 0.8), 'timbale-high': ((128, 0), 65, 1.0), 'timbale-low': ((128, 0), 66, 1.0),
 'guiro-short': ((128, 0), 73, 0.4), 'guiro-long': ((128, 0), 74, 0.9), 'vibraslap': ((128, 0), 58, 1.8), 'shaker': ((128, 0), 82, 0.4), 'sleigh-bells': ((128, 0), 83, 1.0),
 'bell-tree': ((128, 0), 84, 3.4), 'castanets': ((128, 0), 85, 0.4), 'woodblock-low': ((128, 0), 77, 0.5), 'taiko': ((128, 0), 87, 1.8), 'gran-cassa': ((128, 48), 36, 2.4), 'whistle': ((128, 0), 72, 0.7),
}
def drums(spec):
    zones = []
    for name, ((b, p), key, mx, *v) in spec['sounds'].items():
        zs = [(z, sm) for z, sm in preset_zones(b, p, vel=v[0] if v else 118) if z['keyRange'][0] <= key <= z['keyRange'][1]]
        z, sm = zs[0]; x, _ = load(z, sm, False); x, _ = trim_onset(x, None, db=-40, pre=0.0006)
        if len(v) > 1: x = lfilter(*butter(2, v[1], 'highpass', fs=SR), x, axis=0)
        n = min(len(x), int(mx * SR)); x = x[:n].copy(); f = int(min(n * 0.35, 0.8 * SR)); x[n - f:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f)))[:, None]
        zones.append(dict(name=name, x=x, loop=None, ld=0, root=60, lo=0, hi=127, vlo=0, vhi=127, tune=0.0, want=0.0, level=0.0, drum=True, src=sm['name']))
    return zones

NOTES = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
def named_upright(vel):
    def f(n):                                             # A#3vH.flac
        m = re.match(r'([A-G])(#?)(\d)v([HL])\.', n)
        return NOTES[m[1]] + (m[2] == '#') + 12 * (int(m[3]) + 1) if m and m[4] == vel else None
    return f
def named_wurli(*vels):
    def f(n):                                             # eb3mp.flac; this set counts octaves from C3 = 48
        m = re.match(r'([a-g])(b?)(\d)(pp|mp|ff|f)\.', n)
        return NOTES[m[1].upper()] - (m[2] == 'b') + 12 * (int(m[3]) + 1) if m and m[4] in vels else None
    return f
def named_cp80(vel): return lambda n: int(n[:3]) if re.match(r'\d{3}-.*-' + vel + r'\.', n) else None
def named_rhodes(vel): return lambda n: int(n[2:5]) if re.match(r'A_\d{3}__.*_' + vel + r'(-ST)?\.', n) else None
def named_pianet(vel): return lambda n: int(n[:2]) if re.match(r'\d\d_.*_' + vel + r'\.', n) else None
def named_salamander(n):                                  # D#3v10.ogg
    m = re.match(r'([A-G])(#?)(\d)v\d+\.', n)
    return NOTES[m[1]] + (m[2] == '#') + 12 * (int(m[3]) + 1) if m else None

CP = {27, 34, 35, 42, 46, 50, 57, 60, 65, 72, 76, 82, 88, 95, 102}

P = lambda a, b: (lambda r: a + (b - a) * min(1, max(0, (r - 24) / 72)))
SPECS = {
 'grand-piano': dict(kind='oneshot', stereo=True, kbps=128, length=P(8.5, 3.0), fade=1.8, preset=(0, 0), layers=[
    dict(vel=70, range=(0, 104), roots={23, 29, 33, 38, 43, 47, 50, 55, 59, 62, 67, 71, 76, 80, 85, 91, 97, 103}),
    dict(vel=120, range=(105, 127), roots={29, 38, 47, 55, 62, 71, 79, 87, 95, 103}) ]),
 'electric-piano': dict(kind='pluck', body=(3.0, 4.2), kbps=96, preset=(0, 4), layers=[dict(vel=125)]),
 'upright-piano': dict(kind='oneshot', stereo=True, kbps=128, length=P(6.5, 2.2), fade=1.6, layers=[
    dict(files='upright/samples', named=named_upright('L'), range=(0, 84), roots={21, 27, 33, 39, 45, 51, 54, 57, 60, 63, 66, 69, 75, 81, 87, 93, 99, 105}),
    dict(files='upright/samples', named=named_upright('H'), range=(85, 127), roots={24, 30, 36, 42, 48, 54, 57, 60, 66, 72, 78, 84, 90, 96, 102, 108}) ]),
 'rhodes-piano': dict(kind='oneshot', kbps=96, length=P(6.2, 2.4), fade=2.2, layers=[
    dict(files='rhodes/jRhodes3d-mono', named=named_rhodes('2'), range=(0, 64)),
    dict(files='rhodes/jRhodes3d-mono', named=named_rhodes('4'), range=(65, 104)),
    dict(files='rhodes/jRhodes3d-mono', named=named_rhodes('5'), range=(105, 127)) ]),
 'wurlitzer-piano': dict(kind='oneshot', kbps=96, length=P(6.0, 2.4), fade=1.8, layers=[
    dict(files='epianos/Wurlitzer EP200/Samples', named=named_wurli('mp'), range=(0, 72)),
    dict(files='epianos/Wurlitzer EP200/Samples', named=named_wurli('f'), range=(73, 106)),
    dict(files='epianos/Wurlitzer EP200/Samples', named=named_wurli('ff'), range=(107, 127)) ]),
 'stage-piano': dict(kind='oneshot', kbps=96, length=P(7.0, 2.0), fade=2.0, layers=[
    dict(files='epianos/CP80/Samples', named=named_cp80('MP'), range=(0, 92), roots=CP),
    dict(files='epianos/CP80/Samples', named=named_cp80('FF'), range=(93, 127), roots=CP) ]),
 'pipe-organ': dict(kind='sustain', kbps=96, preset=(0, 19), layers=[dict(roots={36, 42, 48, 54, 60, 66, 72, 78, 84, 90, 96})]),
 'hammond-organ': dict(kind='sustain', kbps=96, preset=(0, 17), layers=[dict(roots={39, 43, 48, 52, 56, 59, 62, 68, 72, 75, 80, 84, 89})]),
 'clavinet': dict(kind='pluck', kbps=96, preset=(0, 7), layers=[dict(vel=115)]),
 'nylon-guitar': dict(kind='pluck', kbps=96, preset=(0, 24), layers=[dict()]),
 'steel-guitar': dict(kind='pluck', kbps=96, preset=(0, 25), layers=[dict()]),
 'jazz-guitar': dict(kind='pluck', kbps=96, preset=(0, 26), layers=[dict()]),
 'clean-guitar': dict(kind='pluck', kbps=96, preset=(0, 27), layers=[dict(vel=125)]),
 'muted-guitar': dict(kind='pluck', kbps=96, preset=(0, 28), layers=[dict(vel=125)]),
 'overdrive-guitar': dict(kind='pluck', body=(2.6, 4.2), kbps=96, preset=(0, 29), layers=[dict()]),
 'distortion-guitar': dict(kind='pluck', body=(2.6, 4.2), kbps=96, preset=(0, 30), layers=[dict()]),
 'finger-bass': dict(kind='pluck', body=(2.0, 3.0), kbps=96, preset=(0, 33), layers=[dict()]),
 'pick-bass': dict(kind='pluck', body=(2.0, 3.0), kbps=96, preset=(0, 34), layers=[dict()]),
 'slap-bass': dict(kind='pluck', body=(2.0, 3.0), kbps=96, preset=(0, 36), layers=[dict()]),
 'upright-bass': dict(kind='pluck', kbps=96, preset=(0, 32), layers=[dict()]),
 'violin': dict(kind='sustain', kbps=96, preset=(0, 40), layers=[dict()]),
 'cello': dict(kind='sustain', kbps=96, preset=(0, 42), layers=[dict(vel=90, match=lambda n, z: 'Attack' not in n)]),
 'string-ensemble': dict(kind='sustain', stereo=True, kbps=128, looplen=(1.6, 2.6), xf=0.5, preset=(0, 49), layers=[dict(match=lambda n, z: '_v1' in n)]),
 'pizzicato': dict(kind='oneshot', stereo=True, kbps=112, length=P(1.6, 0.6), fade=0.4, preset=(0, 45), layers=[dict(match=lambda n, z: ('_v1L' in n or '_r1L' in n))]),
 'choir': dict(kind='sustain', kbps=96, preset=(0, 52), layers=[dict(match=lambda n, z: n.endswith('-L'))]),
 'brass-section': dict(kind='sustain', kbps=96, looplen=(1.2, 2.2), xf=0.3, preset=(0, 61), layers=[dict()]),
 'orchestra-hit': dict(kind='oneshot', kbps=96, length=lambda r: 1.2, fade=0.12, preset=(0, 55), layers=[dict()]),
 'flute': dict(kind='sustain', kbps=96, preset=(0, 73), layers=[dict()]),
 'alto-sax': dict(kind='sustain', kbps=96, preset=(0, 65), layers=[dict()]),
 'dulcimer': dict(kind='pluck', kbps=96, preset=(0, 15), layers=[dict()]),
 'marimba': dict(kind='oneshot', kbps=96, length=lambda r: 2.0, fade=0.5, preset=(0, 12), layers=[dict()]),
 'celesta': dict(kind='ring', kbps=112, length=P(4.0, 2.0), preset=(0, 8), layers=[dict(vel=110)]),
 'glockenspiel': dict(kind='ring', kbps=112, length=P(4.2, 2.4), preset=(0, 9), layers=[dict(vel=110)]),
 'music-box': dict(kind='ring', kbps=112, length=P(3.6, 1.8), preset=(0, 10), layers=[dict(vel=110)]),
 'vibraphone': dict(kind='ring', kbps=112, length=P(5.5, 3.0), preset=(0, 11), layers=[dict(vel=110)]),
 'tubular-bells': dict(kind='ring', kbps=112, length=lambda r: 6.5, preset=(0, 14), layers=[dict(vel=110)]),
 'xylophone': dict(kind='ring', kbps=96, length=lambda r: 1.6, preset=(0, 13), layers=[dict(vel=110)]),
 'fretless-bass': dict(kind='pluck', body=(1.6, 2.6), kbps=96, preset=(0, 35), layers=[dict(vel=110, roots={28, 31, 34, 38, 44, 48, 62})]),
 'drums-acoustic': dict(kind='drums', kbps=128, sounds=DRUMS),
 'drums-extra': dict(kind='drums', kbps=128, sounds=DRUMS_EXTRA),
 'drums-gear': dict(kind='drums', kbps=128, sounds=DRUMS_GEAR),
}
STEPS = lambda first, step: set(range(first, 109, step))
SPECS.update({  # the second set of keyboards
 'concert-grand': dict(kind='oneshot', stereo=True, kbps=128, length=P(7.0, 2.2), fade=1.8, layers=[
    dict(files='salamander/v5', named=named_salamander, range=(0, 62), roots=STEPS(21, 6)),
    dict(files='salamander/v10', named=named_salamander, range=(63, 104), roots=STEPS(24, 6)),
    dict(files='salamander/v15', named=named_salamander, range=(105, 127), roots={27, 36, 45, 54, 63, 72, 81, 90, 102}) ]),
 'bright-grand': dict(kind='oneshot', stereo=True, kbps=128, length=P(5.2, 1.7), fade=1.4, layers=[
    dict(files='salamander/v12', named=named_salamander, range=(0, 92), roots=STEPS(21, 6)),
    dict(files='salamander/v16', named=named_salamander, range=(93, 127), roots=STEPS(24, 6)) ]),
 'felt-grand': dict(kind='oneshot', felt=True, kbps=96, length=P(6.0, 2.0), fade=1.8, layers=[
    dict(files='salamander/v1', named=named_salamander, range=(0, 76), roots=STEPS(21, 6)),
    dict(files='salamander/v3', named=named_salamander, range=(77, 127), roots=STEPS(24, 6)) ]),
 'studio-grand': dict(kind='oneshot', kbps=112, length=P(7.4, 2.2), fade=1.8, layers=[
    dict(sf1='ydp-grand-piano/grand-piano', vel=40, range=(0, 66), roots=STEPS(21, 6)),
    dict(sf1='ydp-grand-piano/grand-piano', vel=92, range=(67, 106), roots=STEPS(24, 6)),
    dict(sf1='ydp-grand-piano/grand-piano', vel=120, range=(107, 127), roots={27, 36, 45, 54, 63, 72, 81, 90, 102}) ]),
 'vintage-piano': dict(kind='oneshot', stereo=True, kbps=128, length=P(6.4, 1.9), fade=1.4, layers=[
    dict(sf1='freepats-piano-fb/piano-fb', roots={21, 27, 31, 36, 40, 45, 49, 53, 56, 60, 64, 67, 71, 75, 79, 84, 88, 93, 98, 103, 107}) ]),
 'suitcase-rhodes': dict(kind='oneshot', stereo=True, kbps=128, length=P(5.6, 2.3), fade=2.0, layers=[
    dict(files='rhodes/jRhodes3d-st', named=named_rhodes('2'), range=(0, 48), roots={29, 40, 50, 59, 65, 76, 86, 96}),
    dict(files='rhodes/jRhodes3d-st', named=named_rhodes('4'), range=(49, 84)),
    dict(files='rhodes/jRhodes3d-st', named=named_rhodes('5'), range=(85, 127)) ]),
 'dx-piano': dict(kind='oneshot', kbps=96, length=P(6.6, 2.8), fade=2.0, layers=[
    dict(sf1='freepats-fm-piano-1/fm-piano-1', vel=60, range=(0, 66)),
    dict(sf1='freepats-fm-piano-1/fm-piano-1', vel=80, range=(67, 104)),
    dict(sf1='freepats-fm-piano-1/fm-piano-1', vel=120, range=(105, 127)) ]),
 'fm-piano': dict(kind='oneshot', kbps=112, length=P(7.0, 3.0), fade=2.2, layers=[dict(sf1='freepats-fm-piano-2/fm-piano-2')]),
 'pianet-piano': dict(kind='oneshot', kbps=96, length=P(5.2, 2.0), fade=1.4, layers=[
    dict(files='epianos/Pianet T/Samples', named=named_pianet('P'), range=(0, 82)),
    dict(files='epianos/Pianet T/Samples', named=named_pianet('FF'), range=(83, 127)) ]),
 'jazz-organ': dict(kind='sustain', stereo=True, kbps=112, layers=[dict(sf1='freepats-percussive-organ/instrument', tuned=True)]),
 'rock-organ': dict(kind='sustain', stereo=True, kbps=112, layers=[dict(sf1='freepats-rock-organ/instrument', tuned=True)]),
 'church-organ': dict(kind='sustain', stereo=True, kbps=128, layers=[dict(sf1='freepats-church-organ/church-organ-emulat', tuned=True)]),
 'cathedral-organ': dict(kind='tutti', stereo=True, kbps=128, roots=range(36, 97, 6), layers=[dict()]),
})
TARGET = -20.0     # K-weighted level every melodic instrument is balanced to at velocity 127

def build(args):
    iid, out = args; spec = SPECS[iid]; zones = drums(spec) if spec['kind'] == 'drums' else melodic(spec)
    ch = 2 if spec.get('stereo') else 1; pos = int(HEAD * SR); parts = []; meta = []
    for o in zones:
        x = o['x']; pk = np.abs(x).max(); hot = 0.89 / pk; x = x * hot
        gain = 1.0 / hot if o.get('drum') else 10 ** ((TARGET + o['want'] - (o['level'] + 20 * np.log10(hot))) / 20)
        if x.shape[1] < ch: x = np.repeat(x, ch, 1)
        m = dict(s=round(pos / SR, 5), d=round(len(x) / SR, 5), g=round(float(gain), 4))
        if o.get('drum'): m['n'] = o['name']; m['g'] = 1.0
        else:
            m.update(r=o['root'], lo=o['lo'], hi=o['hi'], t=round(o['tune'], 1))
            if (o['vlo'], o['vhi']) != (0, 127): m.update(vl=o['vlo'], vh=o['vhi'])
            if o['loop']: m.update(ls=round(o['loop'][0], 6), le=round(o['loop'][1], 6))
            if o['ld']: m['ld'] = round(o['ld'], 1)
        meta.append(m); parts.append((pos, x)); pos += len(x) + int(GAP * SR)
    buf = np.zeros((pos + int(0.1 * SR), ch)); buf[int(PULSE * SR)] = 0.9
    for p, x in parts: buf[p:p + len(x)] = x
    rng = np.random.default_rng(1); pcm = np.clip(np.round(buf * 32767 + rng.random(buf.shape) - rng.random(buf.shape)), -32768, 32767).astype('<i2')
    path = os.path.join(out, iid + '.mp3')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', str(ch), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f"{spec['kbps']}k", '-map_metadata', '-1', path], input=pcm.tobytes(), check=True)
    tunes = [round(o['tune'], 1) for o in zones]
    return iid, dict(file=iid + '.mp3', pulse=PULSE, **({'stereo': True} if ch == 2 else {}), zones=meta), os.path.getsize(path), pos / SR, tunes, [round(o['level'], 1) for o in zones]

if __name__ == '__main__':
    out, manifest = sys.argv[2], sys.argv[3]; ids = sys.argv[4:] or list(SPECS); os.makedirs(out, exist_ok=True)
    M = json.load(open(manifest)) if os.path.exists(manifest) else {}
    with ProcessPoolExecutor(4) as ex:
        for iid, m, size, dur, tunes, lv in ex.map(build, [(i, out) for i in ids]):
            M[iid] = m; print(f'{iid:18s} {size/1024:7.0f} KB {dur:6.1f}s zones={len(m["zones"])} tune={tunes[:40]} lv={lv[:12]}')
    json.dump({k: M[k] for k in sorted(M)}, open(manifest, 'w'), separators=(',', ':'))
    print('total MB', round(sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out) if f.endswith('.mp3')) / 1e6, 2))
