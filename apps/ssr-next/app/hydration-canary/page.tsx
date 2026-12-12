'use client';

import type { CSSProperties } from 'react';

// Deliberately broken and linked from nowhere: the attribute and the CSS variable below differ
// between the server render and the first client render. The e2e suite loads this page from the
// development server to prove that its hydration check reports mismatches of this kind.
export default function HydrationCanary() {
  const renderer = typeof window === 'undefined' ? 'fallback' : 'svg';
  const style = { '--glass-frost': renderer === 'svg' ? '0px' : '12px' } as CSSProperties;

  return (
    <main>
      <h1>Hydration mismatch canary</h1>
      <p data-testid="hydration-canary" data-glass-renderer={renderer} style={style}>
        This page renders different markup on the server and in the browser on purpose.
      </p>
    </main>
  );
}
