import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { Glass } from 'ultra-real-liquid-glass';
import type { GlassGroupLens, GlassGroupMember, GlassLensParams, GlassOptions, GlassSourceElement } from 'ultra-real-liquid-glass';
import { Backdrop } from './backdrops';
import { FIGURES, useHarnessParams } from './params';

// Scenes of the WebGL renderer: the backdrop is a texture (canvas, image or video) painted by
// formula at the device's pixel ratio, so that every device pixel of it is known to the tests in
// e2e/tests/webgl-*.spec.ts.
//
//   webgl        one glass over a painted bench, as <Glass source>, or mounted straight
//                through the module (`direct`) to see what it reports when its context is lost;
//                `twin=1` mounts a second glass beside it, `wide` sets the glass's width,
//                `texels=over` paints the canvas wider than the GPU's largest texture, and
//                `taint=<address>` draws a picture of another origin into it first
//   webgl-group  two drops of one group, `gap` CSS px apart, through mountGlassGroup; `figure`
//                makes them the stand's figure instead of 72 px circles (`alone`: one, where
//                the bench puts its glass)
//   webgl-ten    ten glass pills over the photograph, for the cost of a frame

type Painted = 'ramp' | 'ramp-y' | 'grid' | 'stripes' | 'plain' | 'photo';
type SourceKind = 'canvas' | 'img' | 'video';

const BENCH = { width: 360, height: 300 };

/** The largest texture of this browser's WebGL2, from a context made and lost at once; 0 without WebGL2. */
function largestTexture(): number {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 0;
  const largest = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return largest;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

/** The scene's own keys of the address; like the stand's, `#key=value` overrides the query live. */
function useSceneParams(): URLSearchParams {
  const address = useSyncExternalStore(subscribe, () => location.search + location.hash);
  const [query, hash = ''] = address.split('#');
  const values = new URLSearchParams(query);
  for (const [key, value] of new URLSearchParams(hash)) values.set(key, value);
  return values;
}

/**
 * The backdrops of the core stand (harness.css), pixel by pixel, into a bitmap of `columns` ×
 * `rows` stretched over `width` × `height` CSS px. Ramps: red rises 255 over 128 px and green
 * over each 16 px period, from 40 px in; white before that. Grid: 1 px lines every 20 px.
 * Stripes: 4 px black, 4 px white. Plain: one dark colour.
 */
function paint(canvas: HTMLCanvasElement, kind: Exclude<Painted, 'photo'>, width: number, height: number, columns: number, rows: number): void {
  canvas.width = columns;
  canvas.height = rows;
  const scaleX = columns / width;
  const scaleY = rows / height;
  const context = canvas.getContext('2d');
  if (!context) return;
  if (kind === 'plain') {
    context.fillStyle = '#20242c';
    context.fillRect(0, 0, columns, rows);
    return;
  }
  if (kind === 'stripes') {
    context.scale(scaleX, scaleY);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#000';
    for (let x = 0; x < width; x += 8) context.fillRect(x, 0, 4, height);
    return;
  }
  if (kind === 'grid') {
    context.scale(scaleX, scaleY);
    context.fillStyle = '#f3efe6';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#1d2433';
    for (let x = 0; x < width; x += 20) context.fillRect(x, 0, 1, height);
    for (let y = 0; y < height; y += 20) context.fillRect(0, y, width, 1);
    return;
  }
  const image = context.createImageData(canvas.width, canvas.height);
  for (let row = 0; row < canvas.height; row++) {
    for (let column = 0; column < canvas.width; column++) {
      const at = (kind === 'ramp' ? (column + 0.5) / scaleX : (row + 0.5) / scaleY) - 40;
      const offset = (row * canvas.width + column) * 4;
      image.data[offset + 3] = 255;
      if (at < 0) {
        image.data.fill(255, offset, offset + 3);
        continue;
      }
      image.data[offset] = Math.round(Math.min(1, at / 128) * 255);
      image.data[offset + 1] = Math.round(((at % 16) / 16) * 255);
    }
  }
  context.putImageData(image, 0, 0);
}

const fill: CSSProperties = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' };

/**
 * The bench's backdrop as the asked-for kind of element: the painted canvas itself, an image of
 * it (a blob URL), or a video of it (the canvas's capture stream; `animate` moves a dark bar
 * across it, so that the video has new frames). `file` replaces the image or the video with an
 * address: one of another origin, or a recorded video for engines that cannot play a stream.
 * `oversized`: the canvas is painted a few columns wider than the GPU's largest texture.
 */
function usePaintedSource(painted: Painted, kind: SourceKind, animate: boolean, file?: string, oversized = false, taint?: string) {
  const holder = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [element, setElement] = useState<GlassSourceElement | null>(null);

  useEffect(() => {
    const canvas = holder.current?.querySelector('canvas');
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const columns = oversized ? largestTexture() + 8 : Math.round(BENCH.width * dpr);
    if (painted !== 'photo') paint(canvas, painted, BENCH.width, BENCH.height, columns, Math.round(BENCH.height * dpr));
    let frame = 0;
    let url = '';
    let stream: MediaStream | undefined;
    if (kind === 'canvas' && taint) {
      // A picture of another origin drawn into the canvas: WebGL may not read it any more.
      const picture = new Image();
      picture.onload = () => {
        canvas.getContext('2d')?.drawImage(picture, 0, 0, 16, 16);
        setElement(canvas);
      };
      picture.src = taint;
    } else if (kind === 'canvas') {
      setElement(canvas);
    } else if (kind === 'img' && image.current && file) {
      image.current.src = file;
      setElement(image.current);
    } else if (kind === 'img' && image.current) {
      const target = image.current;
      canvas.toBlob((blob) => {
        if (!blob) return;
        url = URL.createObjectURL(blob);
        target.src = url;
        setElement(target);
      });
    } else if (kind === 'video' && video.current && file) {
      video.current.src = file;
      video.current.loop = true;
      video.current.play().catch(() => undefined);
      setElement(video.current);
    } else if (kind === 'video' && video.current) {
      const target = video.current;
      const still = document.createElement('canvas');
      still.width = canvas.width;
      still.height = canvas.height;
      still.getContext('2d')?.drawImage(canvas, 0, 0);
      stream = canvas.captureStream(30);
      target.srcObject = stream;
      target.play().catch(() => undefined);
      const context = canvas.getContext('2d');
      const started = performance.now();
      const step = (time: number) => {
        if (context && animate) {
          context.drawImage(still, 0, 0);
          const x = ((((time - started) / 1000) * 60) % BENCH.width) * (canvas.width / BENCH.width);
          context.fillStyle = '#10131a';
          context.fillRect(x, 0, 6 * (canvas.width / BENCH.width), canvas.height);
        }
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
      setElement(target);
    }
    return () => {
      cancelAnimationFrame(frame);
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (url) URL.revokeObjectURL(url);
      setElement(null);
    };
  }, [painted, kind, animate, file, oversized, taint]);

  const backdrop = (
    <div ref={holder} style={fill}>
      {painted === 'photo' ? <Backdrop kind="photo" /> : <canvas style={fill} data-testid="painted" />}
      {kind === 'img' && <img ref={image} alt="" style={fill} data-testid="source" />}
      {kind === 'video' && <video ref={video} muted playsInline style={{ ...fill, objectFit: 'fill' }} data-testid="source" />}
    </div>
  );
  return { backdrop, element };
}

/** A glass mounted through the module without the core: a host, a canvas, and what it reports. */
function DirectLens({ source, figure }: { source: GlassSourceElement; figure: keyof typeof FIGURES }) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState('loading');
  const { width, height, radius } = FIGURES[figure];

  useEffect(() => {
    const element = host.current;
    const surface = canvas.current;
    if (!element || !surface) return;
    let lens: { dispose(): void } | null = null;
    let cancelled = false;
    void import('ultra-real-liquid-glass/webgl').then(({ mountGlassLens }) => {
      if (cancelled) return;
      // The defaults of the core: a bezel of 0.4 of the short side within 10..56, 0.65 of it deep.
      const bezel = Math.min(56, Math.max(10, 0.4 * Math.min(width, height)));
      const params: GlassLensParams = {
        width,
        height,
        radius,
        shape: 'round',
        bezel,
        profile: 'convex',
        ior: 1.5,
        thickness: 0.65 * bezel,
        dispersion: 0.1,
        frost: 0,
        saturation: 1.2,
        dpr: window.devicePixelRatio || 1,
        quality: 'auto',
      };
      const target = {
        host: element,
        canvas: surface,
        source,
        reportLuminance: (value: number) => element.setAttribute('data-luminance', value.toFixed(3)),
        lost: () => setState('lost'),
      };
      lens = mountGlassLens(target, params);
      setState(lens ? 'live' : 'none');
    });
    return () => {
      cancelled = true;
      lens?.dispose();
    };
  }, [source, width, height, radius]);

  return (
    <div
      ref={host}
      data-testid="glass"
      data-lens={state}
      style={{ position: 'absolute', top: 60, left: 60, width, height, borderRadius: radius, overflow: 'hidden' }}
    >
      <canvas ref={canvas} style={fill} />
    </div>
  );
}

function Bench({ shared }: { shared: GlassOptions }) {
  const { figure, bare, unshaded, label } = useHarnessParams();
  const values = useSceneParams();
  const painted = (values.get('backdrop') ?? 'grid') as Painted;
  const kind = (values.get('source') ?? 'canvas') as SourceKind;
  const { backdrop, element } = usePaintedSource(
    painted,
    kind,
    values.has('animate'),
    values.get('file') ?? undefined,
    values.get('texels') === 'over',
    values.get('taint') ?? undefined,
  );
  const { height, radius } = FIGURES[figure];
  const width = Number(values.get('wide') ?? FIGURES[figure].width);
  const glass = values.has('direct') ? (
    element && <DirectLens source={element} figure={figure} />
  ) : (
    <Glass
      className="bench-glass"
      data-testid="glass"
      radius={radius}
      style={{ width, height }}
      source={element ?? undefined}
      {...shared}
    >
      {label}
    </Glass>
  );
  return (
    <div className={unshaded ? 'bench bench-unshaded' : 'bench'} data-testid="bench" data-source={element ? kind : ''}>
      {backdrop}
      {!bare && glass}
      {values.get('twin') === '1' && (
        <Glass
          data-testid="twin"
          radius={20}
          style={{ position: 'absolute', left: 20, top: 240, width: 120, height: 40 }}
          source={element ?? undefined}
          {...shared}
        />
      )}
    </div>
  );
}

/** The drops of the group scene: circles of 72 px whose gap is centred 104 px from the left, 110 from the top. */
const DROP = 72;
const NECK = { x: 104, y: 110 };

function GroupScene({ shared }: { shared: GlassOptions }) {
  const values = useSceneParams();
  const painted = (values.get('backdrop') ?? 'photo') as Painted;
  const gap = Number(values.get('gap') ?? 40);
  const smoothness = Number(values.get('smoothness') ?? 24);
  const figure = values.get('figure') as keyof typeof FIGURES | null;
  const { width, height, radius } = figure && figure in FIGURES ? FIGURES[figure] : { width: DROP, height: DROP, radius: DROP / 2 };
  const { backdrop, element } = usePaintedSource(painted, 'canvas', false);
  const bench = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const group = useRef<{ lens: GlassGroupLens; members: GlassGroupMember[] } | null>(null);
  const [state, setState] = useState('loading');
  const bare = values.has('bare');
  // Only the left drop, for comparison with the pair.
  const alone = values.has('alone');
  const lightAngle = shared.lightAngle ?? -45;
  const specular = shared.specular ?? 0.9;
  const latest = useRef({ smoothness, lightAngle, specular });
  useEffect(() => {
    latest.current = { smoothness, lightAngle, specular };
  });

  useEffect(() => {
    const container = bench.current;
    const surface = canvas.current;
    const drops = alone ? [left.current] : [left.current, right.current];
    if (!container || !surface || !element || bare || drops.some((drop) => !drop)) return;
    // The defaults of the core: a bezel of 0.4 of the short side within 10..56, 0.65 of it deep.
    const bezel = Math.min(56, Math.max(10, 0.4 * Math.min(width, height)));
    const params: GlassLensParams = {
      width,
      height,
      radius,
      shape: 'round',
      bezel,
      profile: shared.profile ?? 'convex',
      ior: shared.ior ?? 1.5,
      thickness: shared.thickness ?? 0.65 * bezel,
      dispersion: shared.dispersion ?? 0.1,
      frost: shared.frost ?? 0,
      saturation: shared.saturation ?? 1.2,
      dpr: window.devicePixelRatio || 1,
      quality: 'auto',
    };
    const members: GlassGroupMember[] = drops.map((host) => ({ host: host as HTMLDivElement, params }));
    let cancelled = false;
    void import('ultra-real-liquid-glass/webgl').then(({ mountGlassGroup }) => {
      if (cancelled) return;
      const lens = mountGlassGroup(
        { container, canvas: surface, source: element, ...latest.current, lost: () => setState('lost') },
        members,
      );
      group.current = lens && { lens, members };
      setState(lens ? 'live' : 'none');
    });
    return () => {
      cancelled = true;
      group.current?.lens.dispose();
      group.current = null;
    };
  }, [element, bare, alone, width, height, radius, shared.profile, shared.ior, shared.thickness, shared.dispersion, shared.frost, shared.saturation]);

  // The light, its strength and the reach of the merge change on the mounted group, as a light
  // that follows the pointer changes them on every frame.
  useEffect(() => {
    group.current?.lens.update(group.current.members, { smoothness, lightAngle, specular });
  }, [smoothness, lightAngle, specular]);

  const drop = (x: number, y: number): CSSProperties => ({ position: 'absolute', left: x, top: y, width, height, borderRadius: radius });
  // One figure stands where the bench puts its glass; circles stand either side of the neck.
  const [x, y] = figure && alone ? [60, 60] : [NECK.x - gap / 2 - width, NECK.y - height / 2];
  return (
    <div ref={bench} className="bench" data-testid="bench" data-group={state}>
      {backdrop}
      <canvas ref={canvas} style={fill} />
      <div ref={left} data-testid="drop" style={drop(x, y)} />
      {!alone && <div ref={right} data-testid="drop" style={drop(NECK.x + gap / 2, y)} />}
    </div>
  );
}

/** Ten pills over the photograph, each a lens of its own, for the cost of a frame. */
function TenScene({ shared }: { shared: GlassOptions }) {
  const { backdrop, element } = usePaintedSource('photo', 'canvas', false);
  return (
    <div className="bench bench-ten" data-testid="bench">
      {backdrop}
      <div className="ten">
        {Array.from({ length: 10 }, (_, index) => (
          <Glass
            key={index}
            as="button"
            type="button"
            className="gallery-pill"
            radius={26}
            source={element ?? undefined}
            data-testid="glass"
            {...shared}
          >
            Item {index + 1}
          </Glass>
        ))}
      </div>
    </div>
  );
}

export const WEBGL_SCENES = { webgl: Bench, 'webgl-group': GroupScene, 'webgl-ten': TenScene };
