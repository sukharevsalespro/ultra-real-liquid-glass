import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { Glass, frosted, thick } from 'ultra-real-liquid-glass';
import type { GlassOptions } from 'ultra-real-liquid-glass';
import { BACKDROPS, Backdrop, TONES, paintTone } from './backdrops';
import { COMPONENT_SCENES } from './components';
import type { BackdropKind, Tone } from './backdrops';
import { FIGURES, useHarnessParams } from './params';
import { WEBGL_SCENES } from './webgl';
import './harness.css';

interface GalleryCell {
  backdrop: BackdropKind;
  caption: string;
  tone: 'light' | 'dark';
  options: GlassOptions;
}

const GALLERY: GalleryCell[] = [
  { backdrop: 'photo', caption: 'photo · defaults', tone: 'dark', options: { theme: 'dark' } },
  { backdrop: 'grid', caption: 'grid · defaults', tone: 'light', options: {} },
  { backdrop: 'text', caption: 'text · defaults', tone: 'light', options: {} },
  { backdrop: 'stripes', caption: 'stripes · dispersion 0.12', tone: 'dark', options: { dispersion: 0.12, theme: 'dark' } },
  { backdrop: 'photo', caption: 'photo · thick', tone: 'dark', options: { preset: thick, theme: 'dark' } },
  { backdrop: 'text', caption: 'text · frosted', tone: 'light', options: { preset: frosted } },
  { backdrop: 'grid', caption: 'grid · squircle, lip', tone: 'light', options: { shape: 'squircle', profile: 'lip' } },
  { backdrop: 'photo', caption: 'photo · concave', tone: 'dark', options: { profile: 'concave', theme: 'dark' } },
];

function Gallery({ shared }: { shared: GlassOptions }) {
  return (
    <div className="gallery" data-testid="gallery">
      {GALLERY.map(({ backdrop, caption, tone, options }) => (
        <figure key={caption} className="gallery-cell" style={{ margin: 0 }}>
          <Backdrop kind={backdrop} />
          <div className={`gallery-figures gallery-${tone}`}>
            <Glass as="button" type="button" className="gallery-pill" radius={26} {...options} {...shared}>
              Continue
            </Glass>
            <Glass className="gallery-round" radius={32} {...options} {...shared}>
              +
            </Glass>
            <Glass className="gallery-card" radius={28} {...options} {...shared}>
              Refraction index
              <strong>1.50</strong>
            </Glass>
          </div>
          <figcaption>{caption}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/** Ten default pills over the article: the scene of the frame budget (10 glass elements). */
function Ten({ shared }: { shared: GlassOptions }) {
  return (
    <div className="bench bench-ten" data-testid="bench">
      <Backdrop kind="text" />
      <div className="ten">
        {Array.from({ length: 10 }, (_, index) => (
          <Glass key={index} as="button" type="button" className="gallery-pill" radius={26} {...shared}>
            Item {index + 1}
          </Glass>
        ))}
      </div>
    </div>
  );
}

/** Glass on inline elements in running text: a link and a span. */
function Inline({ shared }: { shared: GlassOptions }) {
  return (
    <div className="bench" data-testid="bench">
      <Backdrop kind="stripes" />
      <p className="inline-text">
        Glass on running text: here is{' '}
        <Glass as="a" href="#inline" data-testid="glass" radius={10} {...shared}>
          an inline link
        </Glass>{' '}
        and here{' '}
        <Glass as="span" data-testid="glass-span" radius={10} {...shared}>
          a span
        </Glass>{' '}
        in the same line of text.
      </p>
    </div>
  );
}

/**
 * The card of the bench inside a shadow root: the filter has to live in the same tree as the
 * element that references it. Shadow DOM gets no outside styles, so everything is inline.
 */
function Shadow({ shared }: { shared: GlassOptions }) {
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  const attach = (node: HTMLDivElement | null) => {
    if (node && !root) setRoot(node.shadowRoot ?? node.attachShadow({ mode: 'open' }));
  };
  return (
    <div ref={attach} className="bench" data-testid="bench">
      {root &&
        createPortal(
          <div
            style={{
              position: 'relative',
              width: 360,
              height: 300,
              overflow: 'hidden',
              background: 'repeating-linear-gradient(to right, #000 0 4px, #fff 4px 8px)',
            }}
          >
            <Glass
              data-testid="glass"
              radius={28}
              style={{ position: 'absolute', top: 60, left: 60, width: 240, height: 160 }}
              {...shared}
            />
          </div>,
          root,
        )}
    </div>
  );
}

/**
 * Text on glass over a backdrop the WebGL renderer reads (`backdrop=dark|light|grey|contrast`),
 * for the readability checks: the page sets no colour on the glass unless `ink` asks for one, so
 * the core picks the text colour and the halo from what lies under each glass.
 */
function Readable({ shared }: { shared: GlassOptions }) {
  const params = new URLSearchParams(location.search);
  const tone = (TONES as readonly string[]).includes(params.get('backdrop') ?? '') ? (params.get('backdrop') as Tone) : 'dark';
  const ink = params.get('ink') ?? undefined;
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const paint = useCallback(
    (node: HTMLCanvasElement | null) => {
      if (node) paintTone(node, tone);
      setCanvas(node);
    },
    [tone],
  );
  const own = { source: canvas ?? undefined, style: ink ? { color: ink } : undefined, ...shared };
  return (
    <div className="bench readable" data-testid="bench" data-tone={tone}>
      <canvas ref={paint} className="backdrop" data-testid="painted" />
      <Glass as="button" type="button" className="readable-pill" radius={26} {...own}>
        Continue
      </Glass>
      <Glass className="readable-round" radius={32} {...own}>
        +
      </Glass>
      <Glass className="readable-card" radius={28} {...own}>
        Refraction index
        <strong>1.50</strong>
      </Glass>
    </div>
  );
}

const SCENES = { ten: Ten, inline: Inline, shadow: Shadow, readable: Readable, ...COMPONENT_SCENES, ...WEBGL_SCENES };

/**
 * Test stand of the core, at `/?harness=<scene>`. `gallery` shows every figure over every
 * backdrop; `ten`, `inline` and `shadow` are the scenes above; any other scene is one backdrop
 * with one glass at a fixed place, driven by the address (see params.ts), for the pixel checks
 * in e2e/tests/core-*.spec.ts.
 */
export function Harness() {
  const { scene, figure, bare, unshaded, label, options } = useHarnessParams();
  const backdrop = BACKDROPS.find((kind) => kind === scene);
  const Scene = SCENES[scene as keyof typeof SCENES];

  if (Scene) {
    return (
      <main className="harness">
        <Scene shared={options} />
      </main>
    );
  }
  if (!backdrop) {
    return (
      <main className="harness">
        <Gallery shared={options} />
      </main>
    );
  }
  const { width, height, radius } = FIGURES[figure];
  return (
    <main className="harness">
      <div className={unshaded ? 'bench bench-unshaded' : 'bench'} data-testid="bench">
        <Backdrop kind={backdrop} />
        {!bare && (
          <Glass
            className="bench-glass"
            data-testid="glass"
            radius={radius}
            style={{ width, height }}
            {...options}
          >
            {label}
          </Glass>
        )}
      </div>
    </main>
  );
}
