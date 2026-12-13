# make_audio.py — AETHERISZK Prologue mix.
# VO (Brian, gain-matched to RMS -20 dBFS) + synthesized low drone bed
# (RMS -30 dBFS, ducked 0.38x under VO, swell 1.25x at red_on) + SFX.
# Reads src/cues.json + vo/segN.wav only. Output public/mix.wav.
import json
import wave
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

np.random.seed(7)
SR = 44100

with open('src/cues.json', 'r', encoding='utf-8') as f:
    cues = json.load(f)

DUR = cues['dur']
N = int(DUR * SR) + SR
bed = np.zeros((N, 2), dtype=np.float64)
vox = np.zeros((N, 2), dtype=np.float64)
sfx = np.zeros((N, 2), dtype=np.float64)


def tt(d):
    return np.arange(max(1, int(d * SR))) / SR


def place(buf, sig, t, pan=0.0, gain=1.0):
    i = int(t * SR)
    if i < 0 or i >= N:
        return
    n = min(len(sig), N - i)
    if sig.ndim == 2:
        buf[i:i + n] += sig[:n] * gain
    else:
        l = np.cos((pan + 1.0) * np.pi / 4.0) * 1.4142
        r = np.sin((pan + 1.0) * np.pi / 4.0) * 1.4142
        buf[i:i + n, 0] += sig[:n] * gain * l
        buf[i:i + n, 1] += sig[:n] * gain * r


def filt(x, kind, f, order=3):
    return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), x)


def noise(d):
    return np.random.randn(max(1, int(d * SR)))


# ---------- VO (gain-match per segmen ke RMS -20 dBFS) ----------
for s in cues['segs']:
    sr, data = wavfile.read(f"vo/seg{s['i']}.wav")
    assert sr == SR, f"Expected {SR} Hz for seg{s['i']}, got {sr}"
    if data.dtype == np.int16:
        data = data.astype(np.float64) / 32768.0
    elif data.dtype == np.int32:
        data = data.astype(np.float64) / 2147483648.0
    else:
        data = data.astype(np.float64)
    if data.ndim == 2:
        data = data.mean(axis=1)
    rms = np.sqrt(np.mean(data ** 2)) + 1e-9
    gain = (10 ** (-20.0 / 20.0)) / rms
    place(vox, data * gain, s['start'])

# ---------- Drone bed (sintesis) ----------
n_dur = int(DUR * SR)
t_all = np.arange(n_dur) / SR
lfo = 0.85 + 0.15 * np.sin(2 * np.pi * 0.07 * t_all)
drone = (
    0.55 * np.sin(2 * np.pi * 55.0 * t_all)
    + 0.30 * np.sin(2 * np.pi * 82.41 * t_all)
    + 0.15 * np.sin(2 * np.pi * 110.0 * t_all)
) * lfo
# slow dissonant shimmer on top
drone += 0.06 * np.sin(2 * np.pi * 116.54 * t_all + 0.4 * np.sin(2 * np.pi * 0.11 * t_all))
drone2 = np.column_stack([drone, drone])
fi = min(int(1.0 * SR), n_dur)
fo = min(int(1.2 * SR), n_dur)
drone2[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
drone2[-fo:] *= np.linspace(1.0, 0.0, fo)[:, None]
rms = np.sqrt(np.mean(drone2 ** 2)) + 1e-9
drone2 *= (10 ** (-30.0 / 20.0)) / rms
bed[:n_dur] = drone2

# Ducking bed di bawah VO: 0.38x dengan ramp halus 0.15s
duck = np.ones(N, dtype=np.float64)
for s in cues['segs']:
    a = max(0, int((s['start'] - 0.12) * SR))
    b = min(N, int((s['start'] + s['dur'] + 0.18) * SR))
    if b <= a:
        continue
    ramp = min(int(0.15 * SR), (b - a) // 2)
    segd = np.full(b - a, 0.38, dtype=np.float64)
    if ramp > 0:
        segd[:ramp] = np.linspace(1.0, 0.38, ramp)
        segd[-ramp:] = np.linspace(0.38, 1.0, ramp)
    duck[a:b] = np.minimum(duck[a:b], segd)
bed *= duck[:, None]

# Swell 1.25x dari red_on sampai end_at
relight_at = cues['ev']['red_on']
end_at = cues['ev']['end_at']
i_rel = max(0, min(n_dur, int(relight_at * SR)))
i_end = max(i_rel, min(n_dur, int(end_at * SR)))
if i_end > i_rel:
    swell = np.ones(N, dtype=np.float64)
    sramp = min(int(0.12 * SR), (i_end - i_rel) // 2)
    swell[i_rel:i_end] = 1.25
    if sramp > 0:
        swell[i_rel:i_rel + sramp] = np.linspace(1.0, 1.25, sramp)
        swell[i_end - sramp:i_end] = np.linspace(1.25, 1.0, sramp)
    bed *= swell[:, None]

# ---------- SFX sintetis ----------
def buzz_sfx(d):
    t = tt(d)
    hum = (0.60 * np.sin(2 * np.pi * 120.0 * t)
           + 0.28 * np.sin(2 * np.pi * 240.0 * t)
           + 0.14 * np.sin(2 * np.pi * 360.0 * t))
    sizzle = filt(noise(d), 'band', [4800.0, 7400.0], 2)[:len(t)] * 0.12
    mod = 0.85 + 0.10 * np.sin(2 * np.pi * 0.45 * t) + 0.05 * np.sin(2 * np.pi * 7.5 * t)
    sig = (hum * 0.25 + sizzle) * mod
    fi2 = min(int(0.2 * SR), len(t))
    sig[:fi2] *= np.linspace(0.0, 1.0, fi2)
    return sig


def rain_sfx(d):
    m = max(1, int(d * SR))
    x = filt(noise(d), 'band', [900.0, 5200.0], 2)[:m] * 0.16
    patter = filt(noise(d), 'high', 6000.0, 2)[:m] * 0.05
    out = (x + patter) * (0.85 + 0.15 * np.sin(2 * np.pi * 0.23 * tt(d)[:m]))
    out = np.column_stack([out, out])
    fi2 = min(int(0.4 * SR), m)
    fo2 = min(int(0.4 * SR), m)
    out[:fi2] *= np.linspace(0.0, 1.0, fi2)[:, None]
    out[-fo2:] *= np.linspace(1.0, 0.0, fo2)[:, None]
    return out


def step_sfx():
    d = 0.16
    t = tt(d)
    thud = (filt(noise(d), 'band', [70.0, 420.0], 2)[:len(t)] * np.exp(-t * 38.0) * 0.65
            + np.sin(2 * np.pi * np.cumsum(45.0 + 40.0 * np.exp(-t * 35.0)) / SR) * np.exp(-t * 28.0) * 0.45)
    return thud


def tick_sfx():
    d = 0.05
    t = tt(d)
    return (np.sin(2 * np.pi * 1900.0 * t) * np.exp(-t * 160.0) * 0.5
            + filt(noise(d), 'high', 4000.0, 2)[:len(t)] * np.exp(-t * 120.0) * 0.25)


def flicker_sfx():
    d = 0.24
    m = int(d * SR)
    out = np.zeros(m, dtype=np.float64)
    for off, amp in ((0.0, 0.7), (0.065, 0.9), (0.125, 0.55), (0.18, 0.8)):
        sd = 0.032
        tp = tt(sd)
        sput = (filt(noise(sd), 'band', [1200.0, 5600.0], 2)[:len(tp)] * np.exp(-tp * 75.0) * 0.8
                + np.sin(2 * np.pi * 120.0 * tp) * np.exp(-tp * 55.0) * 0.35)
        i = int(off * SR)
        nn = min(len(sput), m - i)
        out[i:i + nn] += sput[:nn] * amp
    return out * 0.65


def pop_on_sfx():
    d = 0.16
    t = tt(d)
    f_sweep = 85.0 + 145.0 * np.minimum(1.0, t / 0.055)
    pop = np.sin(2 * np.pi * np.cumsum(f_sweep) / SR) * np.exp(-t * 32.0) * 0.65
    spark = filt(noise(d), 'band', [1800.0, 5200.0], 2)[:len(t)] * np.exp(-t * 60.0) * 0.35
    return (pop + spark) * 0.7


def sting_sfx():
    d = 2.2
    t = tt(d)
    atk = np.minimum(1.0, t / 0.04)
    low = (np.sin(2 * np.pi * 55.0 * t) + np.sin(2 * np.pi * 58.3 * t)) * np.exp(-t * 1.15)
    sweep = np.sin(2 * np.pi * np.cumsum(260.0 - 195.0 * (t / d)) / SR) * np.exp(-t * 2.1) * 0.45
    return (low * 0.65 + sweep) * atk * 0.65


def sweep_noise(d, f0, f1, q=1.6):
    x = noise(d)
    out = np.zeros_like(x)
    w_len = 2048
    hop = 1024
    win = np.hanning(w_len)
    nch = max(1, len(x) // hop - 1)
    for k in range(nch):
        s = k * hop
        fc = f0 * (f1 / f0) ** (k / max(1, nch - 1))
        segx = x[s:s + w_len]
        if len(segx) < w_len:
            break
        out[s:s + w_len] += filt(segx, 'band', [max(60.0, fc / q), min(SR / 2.0 - 500.0, fc * q)], 2) * win
    return out / (np.max(np.abs(out)) + 1e-9)


def whoosh_sfx(d):
    x = sweep_noise(d, 300.0, 4200.0)
    return x * (np.sin(np.pi * np.linspace(0.0, 1.0, len(x))) ** 2)


def thud_sfx():
    d = 0.35
    t = tt(d)
    sine_drop = np.sin(2 * np.pi * np.cumsum(48.0 + 72.0 * np.exp(-t * 25.0)) / SR) * np.exp(-t * 11.5)
    body = filt(noise(d), 'low', 680.0, 2)[:len(t)] * np.exp(-t * 42.0) * 0.6
    return (sine_drop + body) * 0.8


for e in cues['sfx']:
    t = e['t']
    ty = e['type']
    g = e.get('gain', 0.8)
    d = e.get('d')
    if ty == 'buzz':
        place(sfx, buzz_sfx(d or DUR), t, 0.0, g)
    elif ty == 'rain':
        place(sfx, rain_sfx(d or 2.0), t, 0.0, g)
    elif ty == 'step':
        place(sfx, step_sfx(), t, 0.0, g)
    elif ty == 'tick':
        place(sfx, tick_sfx(), t, 0.0, g)
    elif ty == 'flicker':
        place(sfx, flicker_sfx(), t, 0.0, g)
    elif ty == 'pop_on':
        place(sfx, pop_on_sfx(), t, 0.0, g)
    elif ty == 'sting':
        place(sfx, sting_sfx(), t, 0.0, g)
    elif ty == 'whoosh':
        place(sfx, whoosh_sfx(d or 0.36), t, 0.0, g)
    elif ty == 'thud':
        place(sfx, thud_sfx(), t, 0.0, g)

# ---------- Mix, trim, fade-out 0.7s, tulis public/mix.wav ----------
mix = np.tanh(vox * 1.0 + bed * 0.9 + sfx * 0.95)[:n_dur]
fo = min(int(0.7 * SR), n_dur)
mix[-fo:] *= np.linspace(1.0, 0.0, fo)[:, None]

with wave.open('public/mix.wav', 'wb') as wf:
    wf.setnchannels(2)
    wf.setsampwidth(2)
    wf.setframerate(SR)
    wf.writeframes((np.clip(mix, -1.0, 1.0) * 32767.0).astype('<i2').tobytes())

print(f"public/mix.wav ok: dur={n_dur / SR:.3f}s")

# ---------- Level check: voice vs bed in spoken sections ----------
vox_rms = np.sqrt(np.mean(vox[:n_dur] ** 2))
bed_rms = np.sqrt(np.mean(bed[:n_dur] ** 2))
print(f"VO RMS {20*np.log10(vox_rms+1e-9):.1f} dBFS | bed RMS {20*np.log10(bed_rms+1e-9):.1f} dBFS | separation {(20*np.log10(vox_rms+1e-9))-(20*np.log10(bed_rms+1e-9)):.1f} dB")
