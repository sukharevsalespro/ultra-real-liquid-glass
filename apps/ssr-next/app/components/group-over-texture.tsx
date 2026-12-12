'use client';

import { useEffect, useRef } from 'react';
import { GlassButton, GlassGroup, GlassPanel } from 'ultra-real-liquid-glass';

/** Two drops of a group over a canvas painted after mount: the texture needs a ref, so a client component. */
export function GroupOverTexture() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const gradient = context.createLinearGradient(0, 0, 320, 180);
    gradient.addColorStop(0, '#16324f');
    gradient.addColorStop(1, '#e07a3f');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 320, 180);
    context.fillStyle = '#f4e9d8';
    for (let x = 0; x < 320; x += 24) context.fillRect(x, 0, 6, 180);
  }, []);
  return (
    <div style={{ position: 'relative', width: 320, height: 180 }}>
      <canvas ref={canvas} width={320} height={180} aria-hidden="true" style={{ position: 'absolute', inset: 0 }} />
      <GlassGroup
        data-testid="ssr-group"
        source={canvas}
        theme="dark"
        style={{ position: 'absolute', inset: 0, display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'center', color: '#fff' }}
      >
        <GlassPanel style={{ width: 128, padding: 16 }}>Drop</GlassPanel>
        <GlassButton>Merge</GlassButton>
      </GlassGroup>
    </div>
  );
}
