import { useEffect, useRef } from 'react';

/**
 * Backdrops with pixels a test can reason about. Every length is in CSS px and nothing depends
 * on the viewport, so a point of the stand is the same point at any device pixel ratio.
 */
export const BACKDROPS = ['ramp', 'ramp-y', 'stripes', 'flat', 'grid', 'text', 'photo'] as const;
export type BackdropKind = (typeof BACKDROPS)[number];

/**
 * A picture drawn by formula: sky, sun, three ridges, water with glints. It has what a
 * photograph has for a lens (smooth gradients, hard silhouettes, fine detail) and no licence.
 */
function paintLandscape(canvas: HTMLCanvasElement): void {
  const scale = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.scale(scale, scale);

  const horizon = height * 0.62;
  const sky = context.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#16324f');
  sky.addColorStop(0.55, '#c8553d');
  sky.addColorStop(1, '#f6c177');
  context.fillStyle = sky;
  context.fillRect(0, 0, width, horizon);

  const sun = context.createRadialGradient(width * 0.68, horizon * 0.8, 0, width * 0.68, horizon * 0.8, height * 0.3);
  sun.addColorStop(0, '#fff6d6');
  sun.addColorStop(0.18, '#ffd98a');
  sun.addColorStop(1, 'rgba(255,217,138,0)');
  context.fillStyle = sun;
  context.fillRect(0, 0, width, horizon);

  const ridges = [
    { base: 0.5, swing: 0.1, period: 97, colour: '#7d4f50' },
    { base: 0.56, swing: 0.07, period: 61, colour: '#4a3540' },
    { base: 0.6, swing: 0.04, period: 37, colour: '#231b2b' },
  ];
  for (const { base, swing, period, colour } of ridges) {
    context.fillStyle = colour;
    context.beginPath();
    context.moveTo(0, horizon);
    for (let x = 0; x <= width; x += 2) {
      const y =
        height * base -
        height * swing * (Math.sin(x / period) * 0.6 + Math.sin(x / (period * 0.37) + 1.3) * 0.4);
      context.lineTo(x, y);
    }
    context.lineTo(width, horizon);
    context.fill();
  }

  const water = context.createLinearGradient(0, horizon, 0, height);
  water.addColorStop(0, '#e9a66b');
  water.addColorStop(0.35, '#3d5a73');
  water.addColorStop(1, '#0f1f33');
  context.fillStyle = water;
  context.fillRect(0, horizon, width, height - horizon);
  for (let row = 0; row < 60; row++) {
    const y = horizon + 2 + ((row * row) / 3600) * (height - horizon - 4);
    const reach = width * (0.06 + 0.3 * (row / 60));
    const x = width * 0.68 + Math.sin(row * 12.9898) * reach;
    context.fillStyle = `rgba(255,236,190,${0.75 - row / 110})`;
    context.fillRect(x - 3 - row * 0.4, y, 6 + row * 0.8, 1 + row / 30);
  }
}

/** Backdrops of the readability scene, painted into a canvas that the glass takes as its source. */
export const TONES = ['dark', 'light', 'grey', 'contrast', 'photo'] as const;
export type Tone = (typeof TONES)[number];

/**
 * `dark` a slate with a faint grain, `light` paper, `grey` the middle where neither white nor
 * near-black text reaches 4.5:1 on its own (relative luminance 0.19), `contrast` the slate with
 * bright slices and spots through it, the case where the mean of the backdrop misleads, and
 * `photo` the landscape of the photo backdrop.
 */
export function paintTone(canvas: HTMLCanvasElement, tone: Tone): void {
  if (tone === 'photo') {
    paintLandscape(canvas);
    return;
  }
  const scale = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.scale(scale, scale);
  const base = { dark: '#1d232b', light: '#e8e4da', grey: '#7a7a7a', contrast: '#1d232b' }[tone];
  context.fillStyle = base;
  context.fillRect(0, 0, width, height);
  // A grain of ±4 levels in 4 px cells, so that the backdrop is not one flat colour.
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      const grain = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      context.fillStyle = `rgba(${grain - Math.floor(grain) < 0.5 ? '0,0,0' : '255,255,255'},0.03)`;
      context.fillRect(x, y, 4, 4);
    }
  }
  if (tone !== 'contrast') return;
  context.fillStyle = '#f4efe2';
  context.beginPath();
  context.moveTo(width * 0.18, 0);
  context.lineTo(width * 0.34, 0);
  context.lineTo(width * 0.62, height);
  context.lineTo(width * 0.46, height);
  context.fill();
  for (const [x, y, radius] of [
    [0.78, 0.22, 26],
    [0.86, 0.7, 18],
    [0.12, 0.66, 14],
  ]) {
    context.beginPath();
    context.arc(width * x, height * y, radius, 0, 2 * Math.PI);
    context.fill();
  }
}

function Landscape() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paintLandscape(canvas.current);
  }, []);
  return <canvas ref={canvas} className="backdrop" data-testid="photo" />;
}

const ARTICLE = [
  'Light slows down when it enters glass, and a ray that arrives at an angle turns towards the normal of the surface. Snell described the turn in 1621: the sines of the two angles stand in the ratio of the two speeds. For window glass that ratio is about 1.5.',
  'A flat pane shifts the picture behind it sideways and nothing more. A curved rim is different. Each point of it has its own normal, so each point sends its ray somewhere else, and the picture near the edge is squeezed, mirrored and pulled inwards.',
  'Blue light is slowed a little more than red. The two colours leave the rim a fraction of a degree apart, and a sharp boundary seen through the edge gains a thin coloured fringe. In a good lens the fringe is narrow enough to go unnoticed until it is looked for.',
  'The same rim reflects. Seen at a grazing angle glass turns into a mirror, which is why the edge facing a lamp carries a bright line while the edge turned away from it stays dark.',
];

export function Backdrop({ kind }: { kind: BackdropKind }) {
  if (kind === 'photo') return <Landscape />;
  if (kind === 'text') {
    return (
      <div className="backdrop backdrop-text">
        {ARTICLE.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
    );
  }
  return <div className={`backdrop backdrop-${kind}`} />;
}
