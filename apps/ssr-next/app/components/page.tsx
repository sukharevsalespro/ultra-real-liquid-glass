import { GlassButton, GlassNav, GlassPanel, GlassProvider, GlassSlider, GlassTabs, GlassToggle, frosted } from 'ultra-real-liquid-glass';
import { LibraryProbe } from '../library-probe';
import { GroupOverTexture } from './group-over-texture';

// Every component rendered from this Server Component under a provider, plus a group over a
// texture from a client one. The e2e suite (components-ssr.spec.ts) hydrates it on the production
// build and on the development server, where React reports attribute and style mismatches too.
export const dynamic = 'force-dynamic';

const TABS = [
  { value: 'day', label: 'Day', content: <p>4 sessions today, 38 minutes in all.</p> },
  { value: 'week', label: 'Week', content: <p>23 sessions this week, 4 h 10 min.</p> },
  { value: 'month', label: 'Month', content: <p>91 sessions this month, 17 h.</p>, disabled: true },
];

const ITEMS = [
  { value: 'home', label: 'Home', href: '#home' },
  { value: 'search', label: 'Search', href: '#search' },
  { value: 'menu', label: 'Menu' },
];

export default function ComponentsPage() {
  return (
    <main style={{ display: 'grid', gap: '1.5rem', maxWidth: '26rem', padding: '1rem' }}>
      <h1>Components: SSR and hydration check</h1>
      <GlassProvider lightAngle={-30}>
        <GlassTabs aria-label="Period" tabs={TABS} defaultValue="week" />
        <GlassPanel as="section" aria-label="Settings" {...frosted} style={{ display: 'grid', gap: '0.75rem' }}>
          <GlassToggle defaultChecked>Light follows the pointer</GlassToggle>
          <GlassToggle disabled>Locked setting</GlassToggle>
          <GlassSlider aria-label="Thickness" defaultValue={40} max={64} />
          <GlassSlider aria-label="Locked level" defaultValue={20} disabled />
          <GlassButton>Continue</GlassButton>
        </GlassPanel>
        <GroupOverTexture />
        <GlassNav aria-label="Sections" items={ITEMS} defaultValue="search" />
      </GlassProvider>
      <LibraryProbe />
    </main>
  );
}
