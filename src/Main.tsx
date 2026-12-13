import React from 'react';
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import cues from './cues.json';

const W = 1080;
const H = 1920;
const FPS = 30;
const RED = '#e10600';
const RED_BRIGHT = '#ff2a1a';
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const smo = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
};
const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;
const hash01 = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const EV = cues.ev as Record<string, number>;
const shotAt = (t: number) => {
  let cur = cues.shots[0];
  for (const s of cues.shots) if (t >= s.start) cur = s;
  return cur;
};
const shotProgress = (t: number) => {
  const s = shotAt(t);
  return {shot: s, p: (t - s.start) / Math.max(0.001, s.end - s.start)};
};

// ---------- caption chunks: words grouped <=5 per chunk within a segment ----------
type Word = {seg: number; t0: number; t1: number; text: string};
const WORDS = cues.words as Word[];
const CHUNKS: Word[][] = [];
{
  let cur: Word[] = [];
  let curSeg = -1;
  for (const w of WORDS) {
    if (w.seg !== curSeg || cur.length >= 5) {
      if (cur.length) CHUNKS.push(cur);
      cur = [];
      curSeg = w.seg;
    }
    cur.push(w);
  }
  if (cur.length) CHUNKS.push(cur);
}
const chunkAt = (t: number) => {
  for (const c of CHUNKS) {
    if (t >= c[0].t0 - 0.06 && t <= c[c.length - 1].t1 + 0.3) return c;
  }
  return null;
};

// ---------- shared SVG bits ----------
const Defs = () => (
  <defs>
    <radialGradient id="redGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor={RED_BRIGHT} stopOpacity="0.85" />
      <stop offset="35%" stopColor={RED} stopOpacity="0.35" />
      <stop offset="100%" stopColor={RED} stopOpacity="0" />
    </radialGradient>
    <radialGradient id="whiteGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor="#fff8d6" stopOpacity="0.9" />
      <stop offset="40%" stopColor="#fff8d6" stopOpacity="0.28" />
      <stop offset="100%" stopColor="#fff8d6" stopOpacity="0" />
    </radialGradient>
    <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor="#030305" />
      <stop offset="70%" stopColor="#0a0c12" />
      <stop offset="100%" stopColor="#11141c" />
    </linearGradient>
    <linearGradient id="roadGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor="#0d0e12" />
      <stop offset="100%" stopColor="#050506" />
    </linearGradient>
    <radialGradient id="vig" cx="50%" cy="46%" r="75%">
      <stop offset="55%" stopColor="#000" stopOpacity="0" />
      <stop offset="100%" stopColor="#000" stopOpacity="0.55" />
    </radialGradient>
  </defs>
);

const Stars = () => (
  <g>
    {Array.from({length: 90}, (_, i) => {
      const x = hash01(i * 3 + 1) * W;
      const y = hash01(i * 3 + 2) * 900;
      const r = 0.6 + hash01(i * 3 + 3) * 1.6;
      const o = 0.25 + hash01(i * 7 + 1) * 0.55;
      return <circle key={i} cx={x} cy={y} r={r} fill="#dfe4ee" opacity={o} />;
    })}
  </g>
);

const Moon = ({x = 830, y = 300, r = 64}: {x?: number; y?: number; r?: number}) => (
  <g opacity={0.92}>
    <circle cx={x} cy={y} r={r + 26} fill="#c9ced8" opacity={0.06} />
    <circle cx={x} cy={y} r={r} fill="#d7dbe2" />
    <circle cx={x - 20} cy={y - 12} r={10} fill="#b9bec8" />
    <circle cx={x + 16} cy={y + 18} r={14} fill="#b9bec8" />
    <circle cx={x + 26} cy={y - 22} r={7} fill="#c2c7d0" />
  </g>
);

// Lamp post: x = base x, y = ground y, s = scale, color white|red, lit, flicker phase
const Lamp = ({
  x,
  y,
  s,
  color,
  lit,
  flick = 0,
}: {
  key?: React.Key;
  x: number;
  y: number;
  s: number;
  color: 'white' | 'red';
  lit: boolean;
  flick?: number;
}) => {
  const h = 210 * s;
  const glowR = 150 * s;
  const glowOp = lit ? (color === 'red' ? 0.95 : 0.85) : 0;
  const flickOp = lit && color === 'red' ? 0.85 + 0.15 * Math.sin(flick * 7) : 1;
  return (
    <g opacity={flickOp}>
      {lit && (
        <circle cx={x} cy={y - h} r={glowR} fill={color === 'red' ? 'url(#redGlow)' : 'url(#whiteGlow)'} opacity={glowOp} />
      )}
      {lit && (
        <ellipse cx={x} cy={y + 6} rx={120 * s} ry={16 * s} fill={color === 'red' ? RED : '#fff8d6'} opacity={color === 'red' ? 0.22 : 0.14} />
      )}
      <rect x={x - 3 * s} y={y - h} width={6 * s} height={h} fill="#0a0a0c" />
      <rect x={x - 3 * s} y={y - h - 8 * s} width={34 * s} height={6 * s} fill="#0a0a0c" />
      <rect x={x + 24 * s} y={y - h - 2 * s} width={10 * s} height={16 * s} fill="#0a0a0c" />
      <circle cx={x + 29 * s} cy={y - h + 8 * s} r={9 * s} fill={lit ? (color === 'red' ? RED_BRIGHT : '#fff6cf') : '#1c1c20'} />
      {lit && color === 'red' && (
        <circle cx={x + 29 * s} cy={y - h + 8 * s} r={26 * s} fill="url(#redGlow)" opacity={0.9} />
      )}
    </g>
  );
};

// Tall black figure: the Lamplighter. stepPhase in seconds, 1 step/sec.
const Lamplighter = ({
  x,
  y,
  s,
  stepPhase,
  lantern = true,
  rim = false,
}: {
  x: number;
  y: number;
  s: number;
  stepPhase: number;
  lantern?: boolean;
  rim?: boolean;
}) => {
  const legSwing = Math.sin(stepPhase * Math.PI) * 26 * s;
  const bob = Math.abs(Math.sin(stepPhase * Math.PI)) * 4 * s;
  return (
    <g transform={`translate(${x} ${y - bob}) scale(${s})`}>
      {/* legs (visible below the coat hem) */}
      <line x1={-8} y1={-135} x2={-8 + legSwing} y2={0} stroke="#000" strokeWidth={13} strokeLinecap="round" />
      <line x1={8} y1={-135} x2={8 - legSwing} y2={0} stroke="#000" strokeWidth={13} strokeLinecap="round" />
      {/* long coat, hem above the knees so the walk reads */}
      <path d="M -34 -160 L 34 -160 L 42 -128 L -42 -128 Z" fill="#000" />
      <path d="M -34 -160 L 34 -160 L 42 -128 L -42 -128 Z" fill="none" stroke="#16161a" strokeWidth={2} />
      {/* torso + arms */}
      <path d="M -30 -330 L 30 -330 L 34 -160 L -34 -160 Z" fill="#000" />
      {/* right arm holding lantern forward */}
      <line x1={26} y1={-300} x2={72} y2={-238} stroke="#000" strokeWidth={15} strokeLinecap="round" />
      {lantern && (
        <g>
          <circle cx={78} cy={-224} r={34} fill="url(#whiteGlow)" opacity={0.85} />
          <rect x={70} y={-240} width={16} height={30} rx={3} fill="#000" stroke="#2a2a2e" strokeWidth={1.5} />
          <circle cx={78} cy={-225} r={7} fill="#fff6cf" />
        </g>
      )}
      {/* left arm down */}
      <line x1={-26} y1={-300} x2={-40} y2={-190} stroke="#000" strokeWidth={15} strokeLinecap="round" />
      {/* head + wide hat */}
      <circle cx={0} cy={-368} r={26} fill="#000" />
      <ellipse cx={0} cy={-388} rx={62} ry={10} fill="#000" />
      <path d="M -34 -388 L -26 -446 L 26 -446 L 34 -388 Z" fill="#000" />
      {rim && <line x1={33} y1={-330} x2={40} y2={-170} stroke={RED} strokeWidth={2.5} opacity={0.45} />}
    </g>
  );
};

// ---------- SHOT 1: wide street, 13 lamps, one red ----------
const Shot1 = ({t, frame}: {t: number; frame: number}) => {
  const {p} = shotProgress(t);
  const zoom = 1 + 0.07 * smo(p);
  const titleIn = interpolate(t, [0, 0.6, 2.0, 2.5], [0, 1, 1, 0], clamp);
  // 13 lamps receding along the road, alternating sides
  const lamps = [];
  for (let i = 0; i < 13; i++) {
    const depth = i / 12; // 0 near, 1 far
    const side = i % 2 === 0 ? 1 : -1;
    const y = 1850 - depth * 780;
    const x = 540 + side * (330 - depth * 260) + (side > 0 ? 60 : -60) * (1 - depth);
    const s = 1.15 - depth * 0.85;
    lamps.push({x, y, s, red: i === 6});
  }
  return (
    <g transform={`translate(${540 - 540 * zoom} ${960 - 960 * zoom}) scale(${zoom})`}>
      <rect x={0} y={0} width={W} height={H} fill="url(#skyGrad)" />
      <Stars />
      <Moon />
      {/* houses */}
      <g fill="#07070a">
        <rect x={-40} y={980} width={300} height={880} />
        <rect x={820} y={1020} width={300} height={840} />
        <rect x={60} y={1150} width={180} height={700} />
        <rect x={840} y={1180} width={170} height={680} />
        <polygon points="260,980 420,980 340,900" />
        <polygon points="820,1020 980,1020 900,940" />
      </g>
      <g fill="#e8d98a" opacity={0.5}>
        <rect x={40} y={1120} width={44} height={60} />
        <rect x={900} y={1160} width={44} height={60} />
      </g>
      {/* road */}
      <polygon points="0,1920 1080,1920 640,1150 440,1150" fill="url(#roadGrad)" />
      <polygon points="520,1920 560,1920 548,1150 532,1150" fill="#c8c8c8" opacity={0.05} />
      {/* lamps */}
      {lamps.map((l, i) => (
        <Lamp key={i} x={l.x} y={l.y} s={l.s} color={l.red ? 'red' : 'white'} lit flick={t} />
      ))}
      {/* fog */}
      <rect x={0} y={1500} width={W} height={420} fill="#0a0c12" opacity={0.35} />
      {/* opening title */}
      <g opacity={titleIn}>
        <text x={540} y={830} textAnchor="middle" fontSize={86} fontWeight={900} letterSpacing={18} fill="#fff" fontFamily="Arial, sans-serif">
          AETHERISZK
        </text>
        <text x={540} y={900} textAnchor="middle" fontSize={30} fontWeight={700} letterSpacing={14} fill={RED_BRIGHT} fontFamily="Arial, sans-serif">
          P R O L O G U E
        </text>
      </g>
    </g>
  );
};

// ---------- SHOT 2: the Lamplighter walks, one lamp per step ----------
const Shot2 = ({t, frame}: {t: number; frame: number}) => {
  const walkT = t - EV.walk_from;
  const figX = lerpN(-60, 1340, smo(walkT / Math.max(0.1, EV.walk_to - EV.walk_from)));
  const pan = interpolate(figX, [-60, 1340], [0, -160], clamp);
  const lampXs = [60, 240, 420, 600, 780, 960, 1140];
  const redIdx = 5;
  return (
    <g>
      <rect x={0} y={0} width={W} height={H} fill="url(#skyGrad)" />
      <Stars />
      <Moon x={880} y={420} r={52} />
      <g transform={`translate(${pan} 0)`}>
        {/* distant houses */}
        <g fill="#07070a">
          <rect x={-100} y={900} width={420} height={700} />
          <rect x={760} y={860} width={460} height={740} />
        </g>
        <g fill="#e8d98a" opacity={0.45}>
          <rect x={-20} y={1020} width={40} height={56} />
          <rect x={860} y={980} width={40} height={56} />
        </g>
        {/* ground */}
        <rect x={-200} y={1500} width={1500} height={420} fill="#070708" />
        <rect x={-200} y={1492} width={1500} height={10} fill="#101014" />
        {/* lamps in a row; each lights as the figure passes */}
        {lampXs.map((lx, i) => (
          <Lamp
            key={i}
            x={lx}
            y={1500}
            s={0.95}
            color={i === redIdx ? 'red' : 'white'}
            lit={i === redIdx ? true : figX > lx + 60}
            flick={t}
          />
        ))}
        {/* the figure */}
        <Lamplighter x={figX} y={1500} s={1.35} stepPhase={walkT} rim />
      </g>
      {/* foreground bushes at bottom */}
      <g fill="#030304">
        <ellipse cx={120} cy={1930} rx={260} ry={110} />
        <ellipse cx={980} cy={1940} rx={300} ry={120} />
        <ellipse cx={540} cy={1960} rx={220} ry={90} />
      </g>
      <rect x={0} y={1780} width={W} height={140} fill="#000" opacity={0.35} />
    </g>
  );
};

// ---------- SHOT 3: rule card ----------
const Shot3 = ({t, frame}: {t: number; frame: number}) => {
  const {fps} = useVideoConfig();
  const {p} = shotProgress(t);
  const scale = spring({frame: frame - Math.round(cues.shots[2].start * fps), fps, config: {damping: 14, stiffness: 90}});
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  return (
    <g>
      <rect x={0} y={0} width={W} height={H} fill="#030304" />
      <g opacity={0.16}>
        <rect x={0} y={0} width={W} height={H} fill="url(#skyGrad)" />
        <Stars />
      </g>
      <g transform={`translate(540 1010) scale(${Math.max(0.01, scale)}) translate(-540 -1010)`}>
        <rect x={120} y={700} width={840} height={620} rx={10} fill="#0a0a0b" stroke={RED} strokeWidth={4} />
        <rect x={120} y={700} width={840} height={620} rx={10} fill="none" stroke={RED_BRIGHT} strokeWidth={1.5} opacity={0.25 + 0.45 * pulse} />
        <text x={540} y={830} textAnchor="middle" fontSize={46} fontWeight={800} letterSpacing={16} fill={RED_BRIGHT} fontFamily="Arial, sans-serif">
          RULE 1
        </text>
        <line x1={340} y1={880} x2={740} y2={880} stroke={RED} strokeWidth={2} opacity={0.7} />
        <text x={540} y={990} textAnchor="middle" fontSize={62} fontWeight={800} fill="#fff" fontFamily="Arial, sans-serif">
          Never be outside
        </text>
        <text x={540} y={1080} textAnchor="middle" fontSize={62} fontWeight={800} fill="#fff" fontFamily="Arial, sans-serif">
          when the red lamp
        </text>
        <text x={540} y={1170} textAnchor="middle" fontSize={62} fontWeight={800} fill={RED_BRIGHT} fontFamily="Arial, sans-serif">
          turns on.
        </text>
      </g>
    </g>
  );
};

// ---------- SHOT 4: boy at the window, rain, the figure stops ----------
const Shot4 = ({t, frame}: {t: number; frame: number}) => {
  const {p} = shotProgress(t);
  const stopped = t >= EV.figure_stop;
  const stopP = smo((t - EV.figure_stop) / 1.2);
  const redGlow = 0.35 + 0.65 * stopP;
  const rain = Array.from({length: 46}, (_, i) => {
    const x = hash01(i * 5 + 1) * W;
    const speed = 900 + hash01(i * 5 + 2) * 500;
    const len = 60 + hash01(i * 5 + 3) * 90;
    const y = ((frame * speed) / FPS + hash01(i * 5 + 4) * H) % H;
    return {x, y, len, o: 0.12 + hash01(i * 5 + 5) * 0.2};
  });
  return (
    <g>
      <rect x={0} y={0} width={W} height={H} fill="#020203" />
      {/* outside the window: street + red lamp glow */}
      <g>
        <rect x={90} y={330} width={900} height={1180} fill="url(#skyGrad)" />
        <circle cx={540} cy={900} r={340} fill="url(#redGlow)" opacity={redGlow} />
        <circle cx={540} cy={700} r={16} fill={RED_BRIGHT} />
        <circle cx={540} cy={700} r={90} fill="url(#redGlow)" opacity={0.9} />
        <rect x={536} y={700} width={8} height={420} fill="#0a0a0c" />
        {/* distant figure, appears + turns at figure_stop */}
        <g opacity={stopP} transform={`translate(${540 + 260 * (1 - stopP)} 1120) scale(${0.9 + 0.2 * stopP})`}>
          <Lamplighter x={0} y={0} s={1.1} stepPhase={0} lantern={false} rim />
        </g>
        {/* rain */}
        {rain.map((r, i) => (
          <line key={i} x1={r.x} y1={r.y} x2={r.x - 14} y2={r.y + r.len} stroke="#9fb0c8" strokeWidth={2.5} opacity={r.o} />
        ))}
        {/* window frame */}
        <rect x={90} y={330} width={900} height={1180} fill="none" stroke="#18181c" strokeWidth={26} />
        <line x1={540} y1={330} x2={540} y2={1510} stroke="#18181c" strokeWidth={18} />
        <line x1={90} y1={920} x2={990} y2={920} stroke="#18181c" strokeWidth={18} />
      </g>
      {/* boy silhouette, back view, bottom center */}
      <g>
        <circle cx={540} cy={1560} r={120} fill="#000" />
        <path d="M 380 1920 L 400 1720 Q 540 1640 680 1720 L 700 1920 Z" fill="#000" />
        <path d="M 400 1720 Q 540 1640 680 1720" fill="none" stroke="#1c1c20" strokeWidth={3} />
      </g>
      {/* red rim light on the boy when the figure stops */}
      <g opacity={stopP}>
        <path d="M 430 1680 Q 540 1620 650 1680" fill="none" stroke={RED} strokeWidth={4} opacity={0.7} />
      </g>
    </g>
  );
};

// ---------- SHOT 5: the door, the red lamp switches on ----------
const Shot5 = ({t, frame}: {t: number; frame: number}) => {
  const {p} = shotProgress(t);
  const on = t >= EV.red_on;
  const onP = smo((t - EV.red_on) / 0.9);
  const flick = on ? (t < EV.red_on + 0.5 ? (Math.sin(t * 40) > 0 ? 1 : 0.25) : 1) : 0;
  const zoom = 1 + 0.1 * smo(p);
  const figX = lerpN(900, 700, smo((t - EV.red_on - 1.2) / 3));
  return (
    <g transform={`translate(${540 - 540 * zoom} ${960 - 960 * zoom}) scale(${zoom})`}>
      <rect x={0} y={0} width={W} height={H} fill="#060607" />
      {/* wall */}
      <rect x={0} y={0} width={W} height={H} fill="#0a0a0d" />
      <g fill="#111114">
        <rect x={0} y={0} width={60} height={H} />
        <rect x={1020} y={0} width={60} height={H} />
      </g>
      {/* door */}
      <g>
        <rect x={340} y={620} width={400} height={1300} fill="#0d0d10" stroke="#1e1e22" strokeWidth={4} />
        <rect x={380} y={680} width={320} height={480} fill="none" stroke="#1a1a1e" strokeWidth={3} />
        <rect x={380} y={1240} width={320} height={480} fill="none" stroke="#1a1a1e" strokeWidth={3} />
        <circle cx={690} cy={1280} r={14} fill="#2a2a2e" />
        {/* red light pool on the door */}
        <rect x={340} y={620} width={400} height={1300} fill={RED} opacity={0.16 * onP * flick} />
      </g>
      {/* lamp above the door */}
      <g>
        <rect x={520} y={480} width={40} height={60} fill="#0a0a0c" />
        <circle cx={540} cy={560} r={26} fill={on ? RED_BRIGHT : '#1c1c20'} opacity={on ? flick : 1} />
        <circle cx={540} cy={560} r={200} fill="url(#redGlow)" opacity={0.95 * onP * flick} />
        <ellipse cx={540} cy={1920} rx={420} ry={90} fill={RED} opacity={0.28 * onP * flick} />
      </g>
      {/* the figure standing in the red pool */}
      <g opacity={onP}>
        <Lamplighter x={figX} y={1920} s={1.5} stepPhase={0} lantern={false} rim />
      </g>
    </g>
  );
};

// ---------- SHOT 6: end card ----------
const Shot6 = ({t, frame}: {t: number; frame: number}) => {
  const {fps} = useVideoConfig();
  const local = frame - Math.round(EV.end_at * fps);
  const a = spring({frame: local, fps, config: {damping: 16, stiffness: 70}});
  const a2 = spring({frame: local - 12, fps, config: {damping: 16, stiffness: 70}});
  const glowPulse = 0.7 + 0.3 * Math.sin(t * 2);
  return (
    <g>
      <rect x={0} y={0} width={W} height={H} fill="#020203" />
      <g opacity={Math.max(0.01, a)}>
        <circle cx={540} cy={560} r={30} fill={RED_BRIGHT} />
        <circle cx={540} cy={560} r={260} fill="url(#redGlow)" opacity={glowPulse} />
        <rect x={536} y={560} width={8} height={180} fill="#0a0a0c" />
        <text x={540} y={860} textAnchor="middle" fontSize={40} fontWeight={700} letterSpacing={18} fill="#cfcfcf" fontFamily="Arial, sans-serif">
          EPISODE 1
        </text>
        <text x={540} y={970} textAnchor="middle" fontSize={88} fontWeight={900} letterSpacing={4} fill="#fff" fontFamily="Arial, sans-serif">
          THE LAMPLIGHTER
        </text>
        <line x1={390} y1={1030} x2={690} y2={1030} stroke={RED} strokeWidth={3} />
      </g>
      <g opacity={Math.max(0.01, a2)}>
        <text x={540} y={1120} textAnchor="middle" fontSize={44} fontWeight={800} letterSpacing={14} fill={RED_BRIGHT} fontFamily="Arial, sans-serif">
          AETHERISZK
        </text>
        <text x={540} y={1180} textAnchor="middle" fontSize={26} fontWeight={600} letterSpacing={8} fill="#777" fontFamily="Arial, sans-serif">
          A NEW SERIES — EVERY NIGHT AT 03:33
        </text>
      </g>
    </g>
  );
};

// ---------- overlays: watermark, clock, subtitles ----------
const Watermark = () => (
  <div
    style={{
      position: 'absolute',
      top: 64,
      left: 56,
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      fontFamily: 'Arial, sans-serif',
    }}
  >
    <div style={{width: 14, height: 14, background: RED_BRIGHT, borderRadius: 2}} />
    <span style={{color: '#fff', fontSize: 30, fontWeight: 800, letterSpacing: 8, opacity: 0.9}}>AETHERISZK</span>
  </div>
);

const ClockHUD = ({t}: {t: number}) => {
  // clock starts 03:32:13 and ticks in real time, hitting 03:33:00
  // exactly at clock_zero_at (46.888s) when the red lamp switches on
  const totalSec = 13.112 + t;
  const frozen = t >= EV.clock_zero_at;
  const dispSec = frozen ? 60 : Math.min(60, Math.floor(totalSec));
  const mm = dispSec >= 60 ? '33' : '32';
  const ss = String(dispSec >= 60 ? 0 : dispSec).padStart(2, '0');
  const flash = frozen && Math.sin(t * 6) > 0;
  return (
    <div
      style={{
        position: 'absolute',
        top: 58,
        right: 56,
        fontFamily: 'monospace',
        fontSize: 40,
        fontWeight: 700,
        color: flash ? '#fff' : RED_BRIGHT,
        letterSpacing: 4,
        textShadow: '0 0 18px rgba(255,42,26,0.7)',
      }}
    >
      03:{mm}:{ss}
    </div>
  );
};

const Subtitles = ({t}: {t: number}) => {
  const chunk = chunkAt(t);
  if (!chunk) return null;
  return (
    <div
      style={{
        position: 'absolute',
        top: 150,
        left: 0,
        width: '100%',
        display: 'flex',
        justifyContent: 'center',
        padding: '0 70px',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          fontFamily: 'Arial, sans-serif',
          fontSize: 54,
          fontWeight: 800,
          lineHeight: 1.28,
          textAlign: 'center',
          textShadow: '0 3px 0 #000, 0 0 20px #000, 0 0 6px #000',
        }}
      >
        {chunk.map((w, i) => {
          const spoken = t >= w.t1;
          const current = t >= w.t0 && t < w.t1;
          const color = current ? RED_BRIGHT : spoken ? '#fff' : '#5a5a5e';
          return (
            <span key={i} style={{color}}>
              {w.text}{' '}
            </span>
          );
        })}
      </div>
    </div>
  );
};

export const Main: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = frame / fps;
  const {shot} = shotProgress(t);
  const inEndCard = shot.id === 6;
  const inHead = t < EV.head_end;
  return (
    <AbsoluteFill style={{background: '#000'}}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{display: 'block'}}>
        <Defs />
        {shot.id === 1 && <Shot1 t={t} frame={frame} />}
        {shot.id === 2 && <Shot2 t={t} frame={frame} />}
        {shot.id === 3 && <Shot3 t={t} frame={frame} />}
        {shot.id === 4 && <Shot4 t={t} frame={frame} />}
        {shot.id === 5 && <Shot5 t={t} frame={frame} />}
        {shot.id === 6 && <Shot6 t={t} frame={frame} />}
        <rect x={0} y={0} width={W} height={H} fill="url(#vig)" />
      </svg>
      {!inEndCard && <Watermark />}
      {!inEndCard && !inHead && <ClockHUD t={t} />}
      {!inEndCard && !inHead && <Subtitles t={t} />}
    </AbsoluteFill>
  );
};
