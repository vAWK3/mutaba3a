import { useMemo } from 'react';
import type { CSSProperties } from 'react';

/**
 * The art for "Just forward." (epic MUT-1067, D4 still and D5 motion from Claude Design, 2026-12-03; the source is the
 * design's Scene component, layouts `d4-wide` and `d4-square`, ported here with its drawing maths unchanged). Shop,
 * supplier and café envelopes travel to one address, become a receipt with its read fields underlined, and land on a
 * To review tray. Each reading direction is composed, never mirrored with CSS: positions, tilt and the stack's fan
 * follow the reading direction, while the stamps, the tray and the light stay as drawn. Colours are the brand tokens,
 * so dark mode follows the page. Decoration only (`aria-hidden`): the heading beside it carries the meaning.
 *
 * Motion (D5): three beats over 2.4 s, three loops, then it rests on the still. Every layer ends on its still pose,
 * and the animation is never attached under `prefers-reduced-motion` (landing.css). `play` attaches it once.
 */

export type ForwardSceneLayout = 'wide' | 'square';

interface Layout {
  W: number;
  H: number;
  sw: number;
  tw: number;
  dash: string;
  ground: { x: number; y: number; r: number }[];
  speed: number[][];
  trails: number[][];
  envs: { x: number; y: number; r: number; s: number; stamp: keyof typeof GLYPH; hero?: boolean }[];
  hub: { x: number; y: number; s: number };
  flier: { x: number; y: number; r: number; s: number };
  stack: { x: number; y: number; s: number; n: number };
}

const GLYPH = {
  shop: 'M-4 -1.5h8l-1-2.5h-6z M-3 -1.5v4.5h6v-4.5',
  box: 'M-3.5 -3h7v6.5h-7z M-1.5 -3v2.5h3v-2.5',
  cup: 'M-3.5 -2.5h5.5v3a2.75 2.75 0 0 1 -5.5 0z M2 -1.5h1a1.4 1.4 0 0 1 0 2.8h-1',
  leaf: 'M-3.5 3.5C-3.5 -2 0 -4 4 -4C4 1 1.5 3.5 -3.5 3.5z M-3.5 3.5L1 -1',
} as const;

const LAYOUTS: Record<ForwardSceneLayout, Layout> = {
  wide: {
    W: 1600,
    H: 1000,
    sw: 9,
    tw: 6,
    dash: '6 18',
    ground: [{ x: 1290, y: 580, r: 300 }],
    speed: [[60, 250, 40], [80, 282, 26], [36, 540, 40], [56, 574, 28], [110, 792, 36]],
    trails: [
      [350, 270, 450, 280, 500, 430, 540, 490],
      [305, 545, 400, 540, 470, 525, 540, 520],
      [392, 790, 470, 770, 510, 610, 545, 550],
      [862, 505, 900, 480, 920, 460, 940, 450],
      [1062, 420, 1110, 400, 1160, 410, 1190, 440],
    ],
    envs: [
      { x: 250, y: 265, r: -9, s: 3, stamp: 'shop' },
      { x: 200, y: 545, r: 5, s: 3.2, stamp: 'box', hero: true },
      { x: 300, y: 800, r: -4, s: 2.8, stamp: 'cup' },
    ],
    hub: { x: 700, y: 520, s: 2.6 },
    flier: { x: 1000, y: 430, r: -8, s: 3 },
    stack: { x: 1290, y: 610, s: 3.4, n: 4 },
  },
  square: {
    W: 800,
    H: 800,
    sw: 6,
    tw: 4.5,
    dash: '5 14',
    ground: [{ x: 580, y: 600, r: 190 }],
    speed: [[34, 170, 26], [46, 192, 18], [24, 400, 26], [34, 610, 24]],
    trails: [
      [220, 185, 280, 200, 290, 330, 306, 380],
      [203, 400, 240, 400, 280, 400, 306, 400],
      [236, 612, 280, 600, 290, 470, 306, 420],
      [532, 392, 566, 380, 590, 360, 606, 346],
      [662, 382, 690, 420, 690, 460, 662, 494],
    ],
    envs: [
      { x: 150, y: 180, r: -9, s: 2.1, stamp: 'shop' },
      { x: 130, y: 400, r: 5, s: 2.2, stamp: 'box', hero: true },
      { x: 170, y: 620, r: -4, s: 2.0, stamp: 'leaf' },
    ],
    hub: { x: 420, y: 400, s: 1.8 },
    flier: { x: 650, y: 330, r: -8, s: 1.9 },
    stack: { x: 580, y: 612, s: 2.3, n: 4 },
  },
};

const RECEIPT = 'M-12 -24h24a6 6 0 0 1 6 6v42l-6-4.5-6 4.5-6-4.5-6 4.5-6-4.5-6 4.5V-18a6 6 0 0 1 6-6z';
const STACK_TILTS = [0, -4, 5, -3];

const FILL = 'var(--m-field-bg)';
const LINE = 'var(--m-primary)';
const DOT = 'var(--m-peach-strong)';

const round2 = (n: number) => Math.round(n * 100) / 100;

export function ForwardScene({ layout, rtl, play = false, className }: { layout: ForwardSceneLayout; rtl: boolean; play?: boolean; className?: string }) {
  const scene = useMemo(() => compose(LAYOUTS[layout], rtl), [layout, rtl]);
  const { L, sg, dir } = scene;
  const placed = (x: number, y: number, r: number, s: number) => `translate(${scene.x(x)} ${y}) rotate(${r * sg}) scale(${s})`;
  const stackBacks = [];
  for (let i = L.stack.n - 1; i >= 1; i -= 1) stackBacks.push(i);
  const style: CSSProperties = { display: 'block', width: '100%', height: 'auto' };

  return (
    <svg
      className={`landing-forward-scene${play ? ' landing-forward-scene--play' : ''}${className ? ` ${className}` : ''}`}
      data-dir={dir}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${L.W} ${L.H}`}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      <g id="ground">
        {L.ground.map((g) => (
          <circle key={`${g.x}-${g.y}`} cx={scene.x(g.x)} cy={g.y} r={g.r} fill={FILL} />
        ))}
      </g>
      <g id="speed" className="a-trail">
        <path d={scene.speedD} fill="none" stroke={LINE} strokeWidth={L.sw} strokeLinecap="round" />
      </g>
      <g id="trail" className="a-trail">
        <path d={scene.trailD} fill="none" stroke={LINE} strokeWidth={L.tw} strokeLinecap="round" strokeDasharray={L.dash} />
      </g>
      <g id="address" transform={placed(L.hub.x, L.hub.y, 0, L.hub.s)}>
        <rect x={-60} y={-18} width={120} height={36} rx={18} fill={FILL} stroke={LINE} strokeWidth={3} />
        <g id="address-mail" transform={`translate(${-38 * sg} 0)`}>
          <rect x={-9} y={-6.5} width={18} height={13} rx={3} fill="none" stroke={LINE} strokeWidth={2.2} strokeLinejoin="round" />
          <path d="M-7.3 -4.4L0 1L7.3 -4.4" fill="none" stroke={LINE} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        </g>
        <path id="address-line" d={rtl ? 'M20 0h-62' : 'M-20 0h62'} fill="none" stroke={LINE} strokeWidth={3} strokeLinecap="round" />
      </g>
      {L.envs.map((e, i) => (
        <g key={e.stamp} id={`envelope-${i + 1}`} transform={placed(e.x, e.y, e.r, e.s)}>
          <g className={e.hero ? `a-env-${dir}` : undefined}>
            <rect x={-30} y={-21} width={60} height={42} rx={8} fill={FILL} stroke={LINE} strokeWidth={3} strokeLinejoin="round" />
            <path id="flap" d="M-25 -15L0 3L25 -15" fill="none" stroke={LINE} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            <g id="stamp" transform={`translate(${18 * sg} 10)`}>
              <circle r={7} fill={FILL} stroke={LINE} strokeWidth={2} />
              <path d={GLYPH[e.stamp]} fill="none" stroke={LINE} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </g>
        </g>
      ))}
      <g id="receipt-flying" transform={placed(L.flier.x, L.flier.y, L.flier.r, L.flier.s)}>
        <g className={`a-fly-${dir}`}>
          <path d={RECEIPT} fill={FILL} stroke={LINE} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          <path id="lines" d={scene.linesD} fill="none" stroke={LINE} strokeWidth={3} strokeLinecap="round" />
          <g id="read-fields">
            {scene.underlines.map((d) => (
              <path key={d} className="a-ul" d={d} pathLength={1} strokeDasharray={1} fill="none" stroke={DOT} strokeWidth={2} strokeLinecap="round" />
            ))}
          </g>
        </g>
      </g>
      <g id="stack" transform={placed(L.stack.x, L.stack.y, 0, L.stack.s)}>
        {stackBacks.map((i) => (
          <g key={i} id={`receipt-back-${i}`} transform={`translate(${4 * i * sg} ${-4 - 4 * i}) rotate(${STACK_TILTS[i]! * sg})`}>
            <path d={RECEIPT} fill={FILL} stroke={LINE} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          </g>
        ))}
        <g id="receipt-top" transform="translate(0 -4)">
          <g className={`a-top-${dir}`}>
            <path d={RECEIPT} fill={FILL} stroke={LINE} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            <path id="top-lines" d={scene.linesD} fill="none" stroke={LINE} strokeWidth={3} strokeLinecap="round" />
            <path id="top-read-fields" d={scene.underlines.join('')} fill="none" stroke={DOT} strokeWidth={2} strokeLinecap="round" />
          </g>
        </g>
        <rect id="tray" x={-34} y={6} width={68} height={26} rx={9} fill={FILL} stroke={LINE} strokeWidth={3} strokeLinejoin="round" />
        <circle id="nuqta" cx={0} cy={19} r={5} fill={DOT} />
        <g id="sparks" className="a-spark">
          <path d="M-36 -30l-6-6M36 -30l6-6" fill="none" stroke={LINE} strokeWidth={3} strokeLinecap="round" />
          <circle cx={-44 * sg} cy={-8} r={2.5} fill={DOT} />
          <circle cx={44 * sg} cy={-22} r={2.5} fill={LINE} />
        </g>
      </g>
    </svg>
  );
}

function compose(L: Layout, rtl: boolean) {
  const sg = rtl ? -1 : 1;
  const x = (v: number) => round2(rtl ? L.W - v : v);
  const speedD = L.speed.map((a) => `M${x(a[0]!)} ${a[1]}H${x(a[0]! + a[2]!)}`).join('');
  const trailD = L.trails.map((a) => `M${x(a[0]!)} ${a[1]}C${x(a[2]!)} ${a[3]} ${x(a[4]!)} ${a[5]} ${x(a[6]!)} ${a[7]}`).join('');
  return {
    L,
    sg,
    dir: rtl ? ('rtl' as const) : ('ltr' as const),
    x,
    speedD,
    trailD,
    linesD: rtl ? 'M10 -13h-20M10 -2h-12M10 9h-16' : 'M-10 -13h20M-10 -2h12M-10 9h16',
    underlines: rtl ? ['M10 -9h-20', 'M10 2h-12', 'M10 13h-16'] : ['M-10 -9h20', 'M-10 2h12', 'M-10 13h16'],
  };
}
