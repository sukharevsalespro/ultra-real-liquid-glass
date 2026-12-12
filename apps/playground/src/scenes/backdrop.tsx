import { useCallback } from 'react';
import type { GlassSourceElement, GlassTheme } from 'ultra-real-liquid-glass';
import { DepartureBoard } from 'ultra-real-liquid-glass/demo-board';
import { COVER, GRADIENT } from '../stage';
import { Article } from './article';
import { Interface } from './interface';
import { PHOTOS } from './photos';

/**
 * The scenes, the theme of text on their glass and whether captions go on frosted plates: over
 * text (a page, an interface, a departure board) clear glass with a caption does not read.
 */
export const SCENES = [
  { id: 'evening', label: 'Вечер', theme: 'dark', plates: false },
  { id: 'photo', label: 'Пляж', theme: 'light', plates: false },
  { id: 'video', label: 'Видео', theme: 'dark', plates: true },
  { id: 'article', label: 'Статья', theme: 'light', plates: true },
  { id: 'interface', label: 'Интерфейс', theme: 'light', plates: true },
  { id: 'gradient', label: 'Градиент', theme: 'light', plates: false },
  { id: 'own', label: 'Своё фото', theme: 'dark', plates: false },
] as const satisfies readonly { id: string; label: string; theme: GlassTheme; plates: boolean }[];
export type SceneId = (typeof SCENES)[number]['id'];

type SourceListener = (element: GlassSourceElement | null) => void;

/** A ref callback that hands the element to `onSource` and runs `start` on it until it detaches. */
function useBackdropRef<E extends GlassSourceElement>(onSource: SourceListener | undefined, start: (element: E) => () => void) {
  return useCallback(
    (element: E | null) => {
      if (!element) return;
      onSource?.(element);
      const stop = start(element);
      return () => {
        stop();
        onSource?.(null);
      };
    },
    [onSource, start],
  );
}

const idle = () => () => undefined;

/**
 * A photograph over the whole stage, cut to fit (`object-fit: cover`, which the WebGL renderer
 * reads). Both pictures were generated for the playground (DECISIONS.md, playground).
 */
function Picture({ src, testId, onSource }: { src: string; testId: string; onSource?: SourceListener }) {
  const attach = useBackdropRef(onSource, idle);
  return <img ref={attach} style={COVER} src={src} alt="" decoding="async" data-testid={testId} />;
}

function OwnPhoto({ url, onSource }: { url: string | null; onSource?: SourceListener }) {
  const attach = useBackdropRef(onSource, idle);
  if (!url) return <div className="pg-backdrop pg-own-empty" />;
  return <img ref={attach} className="pg-backdrop pg-own" src={url} alt="" data-testid="backdrop-own" />;
}

interface BackdropProps {
  scene: SceneId;
  ownPhoto: string | null;
  /** Receives the element that holds the backdrop as a texture (photo, video, own photo), or null. */
  onSource?: SourceListener;
}

export function Backdrop({ scene, ownPhoto, onSource }: BackdropProps) {
  switch (scene) {
    case 'photo':
      return <Picture src={PHOTOS.photo.url} testId="backdrop-photo" onSource={onSource} />;
    case 'evening':
      return <Picture src={PHOTOS.evening.url} testId="backdrop-evening" onSource={onSource} />;
    case 'video':
      return <DepartureBoard className="pg-backdrop" data-testid="backdrop-video" onSource={onSource} />;
    case 'own':
      return <OwnPhoto url={ownPhoto} onSource={onSource} />;
    case 'article':
      return <Article />;
    case 'interface':
      return <Interface />;
    case 'gradient':
      return <div className="pg-backdrop" style={{ background: GRADIENT }} data-testid="backdrop-gradient" />;
  }
}
