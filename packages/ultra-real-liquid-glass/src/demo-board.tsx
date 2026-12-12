'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { HTMLAttributes } from 'react';
import { paintBoard } from './departure-board-paint';

type BoardElement = HTMLCanvasElement | HTMLVideoElement;

const BOARD_FPS = 30;

/**
 * Plays the departure board in `element`: through a stream captured from a canvas of its own
 * when `element` is a video, straight into it when it is a canvas.
 */
function playBoard(element: HTMLVideoElement | HTMLCanvasElement): () => void {
  const canvas = element instanceof HTMLCanvasElement ? element : document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return () => undefined;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;
  // Time since the page loaded, so that the two copies of the comparison show the same frame.
  const paint = (now: number) => paintBoard(context, width, height, now / 1000);
  const resize = () => {
    width = element.clientWidth;
    height = element.clientHeight;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    paint(performance.now());
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(element);

  let handle = 0;
  let last = 0;
  const frame = (now: number) => {
    if (now - last >= 1000 / BOARD_FPS - 1) {
      paint(now);
      last = now;
    }
    handle = requestAnimationFrame(frame);
  };
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) handle = requestAnimationFrame(frame);

  let stream: MediaStream | undefined;
  if (element instanceof HTMLVideoElement) {
    stream = canvas.captureStream(BOARD_FPS);
    element.srcObject = stream;
    // Muted inline video may autoplay everywhere; a refusal leaves the first frame on screen.
    element.play().catch(() => undefined);
  }
  return () => {
    cancelAnimationFrame(handle);
    observer.disconnect();
    for (const track of stream?.getTracks() ?? []) track.stop();
    if (element instanceof HTMLVideoElement) element.srcObject = null;
  };
}

const subscribe = () => () => undefined;
const canCapture = () => 'captureStream' in HTMLCanvasElement.prototype;
const serverSnapshot = () => false;

interface DepartureBoardProps extends HTMLAttributes<BoardElement> {
  onSource?: (source: BoardElement | null) => void;
}

/** The animated playground backdrop. Its actual video or canvas can be passed as a glass source. */
export function DepartureBoard({ onSource, ...attributes }: DepartureBoardProps) {
  const captures = useSyncExternalStore(subscribe, canCapture, serverSnapshot);
  const [element, attach] = useState<BoardElement | null>(null);
  useEffect(() => {
    if (!element) return;
    const stop = playBoard(element);
    onSource?.(element);
    return () => {
      stop();
      onSource?.(null);
    };
  }, [element, onSource]);
  return captures ? (
    <video {...attributes} ref={attach} muted playsInline autoPlay disablePictureInPicture />
  ) : (
    <canvas {...attributes} ref={attach} />
  );
}
