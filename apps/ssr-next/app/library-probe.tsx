'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { VERSION } from 'ultra-real-liquid-glass';

type LazyEntryState = 'loading' | 'loaded' | 'failed';

const subscribeToNothing = () => () => {};

export function LibraryProbe() {
  const hydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const [webglEntry, setWebglEntry] = useState<LazyEntryState>('loading');

  useEffect(() => {
    let cancelled = false;
    import('ultra-real-liquid-glass/webgl').then(
      () => {
        if (!cancelled) setWebglEntry('loaded');
      },
      () => {
        if (!cancelled) setWebglEntry('failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <dl data-testid="library-probe" data-hydrated={hydrated}>
      <dt>Library version</dt>
      <dd data-testid="library-version">{VERSION}</dd>
      <dt>WebGL entry (lazy import)</dt>
      <dd data-testid="webgl-entry">{webglEntry}</dd>
    </dl>
  );
}
