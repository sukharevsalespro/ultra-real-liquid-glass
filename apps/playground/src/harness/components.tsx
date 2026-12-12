import { useCallback, useState, useSyncExternalStore } from 'react';
import {
  GlassButton,
  GlassGroup,
  GlassNav,
  GlassPanel,
  GlassProvider,
  GlassSlider,
  GlassTabs,
  GlassToggle,
} from 'ultra-real-liquid-glass';
import type { GlassOptions } from 'ultra-real-liquid-glass';
import { Backdrop } from './backdrops';

// Scenes of the components for e2e/tests/components-*.spec.ts, at `/?harness=components`,
// `spring` and `group`. `backdrop=photo|grid` picks what lies under them.

const CSS = `
.cmp { position: relative; min-height: 100vh; overflow: hidden; font: 15px/1.4 system-ui, sans-serif; }
.cmp-layout { position: relative; display: grid; gap: 28px; padding: 24px 16px 104px; max-width: 420px; margin: 0 auto; }
.cmp-wide .cmp-layout { grid-template-columns: 240px 420px; justify-content: center; align-items: start; max-width: none; padding: 56px 40px; gap: 56px; }
.cmp-main { display: grid; gap: 22px; align-content: start; }
.cmp-card { display: grid; gap: 14px; }
.cmp-eyebrow { font-size: 13px; font-weight: 500; }
.cmp-figure { font: 700 44px/1 system-ui, sans-serif; letter-spacing: -0.02em; }
.cmp-field { display: grid; gap: 2px; }
.cmp-field-label { display: flex; justify-content: space-between; font-size: 13px; font-weight: 500; }
.cmp-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.cmp-dock { position: fixed; left: 16px; right: 16px; bottom: 20px; max-width: 420px; margin: 0 auto; }
.cmp-tab-text { margin: 0; font-size: 14px; }
.cmp-dark { color: #fff; }
.cmp-light { color: #10131a; }
`;

const ICON = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  viewBox: '0 0 24 24',
} as const;

const ITEMS = [
  {
    value: 'home',
    label: 'Home',
    href: '#home',
    icon: (
      <svg {...ICON}>
        <path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" />
      </svg>
    ),
  },
  {
    value: 'search',
    label: 'Search',
    href: '#search',
    icon: (
      <svg {...ICON}>
        <circle cx="11" cy="11" r="6" />
        <path d="m20 20-4.2-4.2" />
      </svg>
    ),
  },
  {
    value: 'library',
    label: 'Library',
    href: '#library',
    icon: (
      <svg {...ICON}>
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
      </svg>
    ),
  },
  {
    value: 'profile',
    label: 'Profile',
    href: '#profile',
    icon: (
      <svg {...ICON}>
        <circle cx="12" cy="8.5" r="3.5" />
        <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
      </svg>
    ),
  },
];

const TABS = [
  { value: 'day', label: 'Day', content: <p className="cmp-tab-text">4 sessions today, 38 minutes in all.</p> },
  { value: 'week', label: 'Week', content: <p className="cmp-tab-text">23 sessions this week, 4 h 10 min.</p> },
  { value: 'month', label: 'Month', content: <p className="cmp-tab-text">91 sessions this month, 17 h.</p> },
];

function backdropParam(): 'photo' | 'grid' {
  return new URLSearchParams(location.search).get('backdrop') === 'grid' ? 'grid' : 'photo';
}

const wideQuery = '(min-width: 900px)';
function useWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = matchMedia(wideQuery);
      list.addEventListener('change', listener);
      return () => list.removeEventListener('change', listener);
    },
    () => matchMedia(wideQuery).matches,
  );
}

/** Every component over one backdrop, as an application would lay them out on a phone or a laptop. */
function Components({ shared }: { shared: GlassOptions }) {
  const backdrop = backdropParam();
  const dark = backdrop === 'photo';
  const wide = useWide();
  const [presses, setPresses] = useState(0);
  const [thickness, setThickness] = useState(40);
  return (
    <div className={`cmp ${wide ? 'cmp-wide' : ''} ${dark ? 'cmp-dark' : 'cmp-light'}`} data-testid="components">
      <style>{CSS}</style>
      <Backdrop kind={backdrop} />
      <GlassProvider theme={dark ? 'dark' : 'light'} {...shared}>
        <div className="cmp-layout">
          {wide && <GlassNav orientation="vertical" aria-label="Sections" items={ITEMS} defaultValue="library" />}
          <div className="cmp-main">
            <GlassTabs aria-label="Period" tabs={TABS} defaultValue="week" />
            <GlassPanel className="cmp-card" data-testid="panel">
              <span className="cmp-eyebrow">Refraction index</span>
              <strong className="cmp-figure">1.50</strong>
              <GlassToggle defaultChecked>Light follows the pointer</GlassToggle>
              <GlassToggle disabled>Locked setting</GlassToggle>
              <div className="cmp-field">
                <span className="cmp-field-label">
                  <span id="thickness-label">Thickness</span>
                  <span>{thickness} px</span>
                </span>
                <GlassSlider aria-labelledby="thickness-label" min={0} max={64} value={thickness} onValueChange={setThickness} />
              </div>
              <div className="cmp-field">
                <span className="cmp-field-label">
                  <span id="locked-label">Locked level</span>
                  <span>20 %</span>
                </span>
                <GlassSlider aria-labelledby="locked-label" disabled defaultValue={20} />
              </div>
            </GlassPanel>
            <div className="cmp-row">
              <GlassButton onClick={() => setPresses((count) => count + 1)}>Continue</GlassButton>
              <GlassButton>Cancel</GlassButton>
              <GlassButton disabled>Disabled</GlassButton>
              <span data-testid="presses" aria-live="polite">
                {presses} {presses === 1 ? 'press' : 'presses'}
              </span>
            </div>
          </div>
          {!wide && <GlassNav className="cmp-dock" aria-label="Sections" items={ITEMS} defaultValue="library" />}
        </div>
      </GlassProvider>
    </div>
  );
}

/** One button at a fixed place over the grid, for the frame series of the spring. */
function Spring({ shared }: { shared: GlassOptions }) {
  return (
    <div className="bench" data-testid="bench">
      <Backdrop kind="grid" />
      <GlassButton data-testid="spring" style={{ position: 'absolute', top: 100, left: 96, width: 168, height: 52 }} {...shared}>
        Press
      </GlassButton>
    </div>
  );
}

/**
 * Drops in a `<GlassGroup>` over the photo given as a texture. They merge where the WebGL module
 * draws the group; without it each drop is glass of its own.
 */
function Group({ shared }: { shared: GlassOptions }) {
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const findCanvas = useCallback((node: HTMLElement | null) => setSource(node?.querySelector('canvas') ?? null), []);
  return (
    <div className="bench" data-testid="bench" style={{ width: 390, height: 320 }}>
      <div ref={findCanvas} style={{ position: 'absolute', inset: 0 }}>
        <Backdrop kind="photo" />
      </div>
      <GlassGroup
        data-testid="group"
        theme="dark"
        source={source ?? undefined}
        {...shared}
        style={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', gap: 12, color: '#fff' }}
      >
        <GlassPanel style={{ width: 220, textAlign: 'center' }}>Drops</GlassPanel>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          {['A', 'B', 'C'].map((name) => (
            <GlassButton key={name} radius={28} style={{ width: 56, height: 56, padding: 0 }}>
              {name}
            </GlassButton>
          ))}
        </div>
      </GlassGroup>
    </div>
  );
}

/**
 * Sixteen drops of one group, the most its canvas draws, apart by more than the reach of the
 * merge: one WebGL context draws them all.
 */
function Group16({ shared }: { shared: GlassOptions }) {
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const findCanvas = useCallback((node: HTMLElement | null) => setSource(node?.querySelector('canvas') ?? null), []);
  return (
    <div className="bench" data-testid="bench" style={{ width: 390, height: 390 }}>
      <div ref={findCanvas} style={{ position: 'absolute', inset: 0 }}>
        <Backdrop kind="photo" />
      </div>
      <GlassGroup
        data-testid="group"
        theme="dark"
        source={source ?? undefined}
        {...shared}
        style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: 'repeat(4, 48px)', placeContent: 'center', gap: 36, color: '#fff' }}
      >
        {Array.from({ length: 16 }, (_, index) => (
          <GlassButton key={index} radius={24} style={{ width: 48, height: 48, padding: 0 }}>
            {index + 1}
          </GlassButton>
        ))}
      </GlassGroup>
    </div>
  );
}

export const COMPONENT_SCENES = { components: Components, spring: Spring, group: Group, group16: Group16 };
