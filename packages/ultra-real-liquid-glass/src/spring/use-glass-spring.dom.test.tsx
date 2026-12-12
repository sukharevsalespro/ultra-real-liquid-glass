import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GlassProvider } from '../core/provider';
import { REDUCED_MOTION, stubMatchMedia } from '../core/test/media';
import type { UseGlassSpringOptions } from './index';
import { useGlassSpring } from './index';

const spring = vi.hoisted(() => ({ detach: vi.fn(), attach: vi.fn() }));
vi.mock('./attach', () => ({
  attachGlassSpring: (...args: unknown[]) => {
    spring.attach(...args);
    return spring.detach;
  },
}));

function Handle(options: UseGlassSpringOptions) {
  const ref = useGlassSpring<HTMLDivElement>(options);
  return <div ref={ref} data-testid="handle" />;
}

beforeEach(() => {
  spring.attach.mockClear();
  spring.detach.mockClear();
  stubMatchMedia();
  return () => vi.unstubAllGlobals();
});

describe('useGlassSpring', () => {
  it('attaches the spring of glass to any element, with the elasticity of the nearest provider', async () => {
    render(
      <GlassProvider elasticity={0.5}>
        <Handle stiffness={600} />
      </GlassProvider>,
    );
    await waitFor(() => expect(spring.attach).toHaveBeenCalledTimes(1));
    expect(spring.attach).toHaveBeenCalledWith(
      screen.getByTestId('handle'),
      expect.objectContaining({ elasticity: 0.5, stiffness: 600 }),
    );
  });

  it('stays off at elasticity 0 and under reduced motion, and detaches when either comes', async () => {
    const media = stubMatchMedia();
    const { rerender } = render(<Handle elasticity={0} />);
    await act(() => Promise.resolve());
    expect(spring.attach).not.toHaveBeenCalled();

    rerender(<Handle elasticity={1} />);
    await waitFor(() => expect(spring.attach).toHaveBeenCalledTimes(1));
    act(() => media.set(REDUCED_MOTION, true));
    await waitFor(() => expect(spring.detach).toHaveBeenCalledTimes(1));
    expect(spring.attach).toHaveBeenCalledTimes(1);
  });

  it('waits for a trigger given as null, then listens on it', async () => {
    function WithTrigger() {
      const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
      const ref = useGlassSpring<HTMLDivElement>({ trigger });
      return (
        <>
          <div ref={ref} data-testid="handle" />
          <button type="button" ref={setTrigger}>
            grab
          </button>
        </>
      );
    }
    render(<WithTrigger />);
    await waitFor(() => expect(spring.attach).toHaveBeenCalledTimes(1));
    expect(spring.attach).toHaveBeenCalledWith(
      screen.getByTestId('handle'),
      expect.objectContaining({ trigger: screen.getByRole('button') }),
    );
  });
});
