import { describe, expect, it } from 'vitest';
import { RefCache } from './cache';

function setup(idleLimit: number) {
  const disposed: string[] = [];
  const created: string[] = [];
  const cache = new RefCache<string>(idleLimit, (value) => disposed.push(value));
  const acquire = (key: string) =>
    cache.acquire(key, async () => {
      created.push(key);
      return `value of ${key}`;
    });
  return { cache, acquire, created, disposed };
}

/** Lets the promise reactions queued by the cache run. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('RefCache', () => {
  it('creates a value once and shares it between users of the key', async () => {
    const { acquire, created } = setup(4);
    const first = acquire('a');
    const second = acquire('a');
    expect(second).toBe(first);
    expect(await first).toBe('value of a');
    expect(created).toEqual(['a']);
  });

  it('keeps a released value for the next user', async () => {
    const { cache, acquire, created, disposed } = setup(4);
    await acquire('a');
    cache.release('a');
    await acquire('a');
    await settled();
    expect(created).toEqual(['a']);
    expect(disposed).toEqual([]);
  });

  it('disposes the least recently used idle values beyond the limit', async () => {
    const { cache, acquire, disposed } = setup(2);
    for (const key of ['a', 'b', 'c', 'd']) await acquire(key);
    for (const key of ['a', 'b', 'c']) cache.release(key);
    await settled();
    expect(disposed).toEqual(['value of a']);

    cache.release('d');
    await settled();
    expect(disposed).toEqual(['value of a', 'value of b']);
  });

  it('counts recency from the last release, not from creation', async () => {
    const { cache, acquire, disposed } = setup(1);
    await acquire('a');
    await acquire('b');
    cache.release('b');
    cache.release('a');
    await settled();
    expect(disposed).toEqual(['value of b']);
  });

  it('never disposes a value that still has a user', async () => {
    const { cache, acquire, created, disposed } = setup(0);
    await acquire('held');
    await acquire('held');
    for (const key of ['a', 'b', 'c']) {
      await acquire(key);
      cache.release(key);
    }
    cache.release('held');
    await settled();
    expect(disposed).toEqual(['value of a', 'value of b', 'value of c']);

    cache.release('held');
    await settled();
    expect(disposed).toContain('value of held');
    await acquire('held');
    expect(created.filter((key) => key === 'held')).toHaveLength(2);
  });

  it('ignores a release without a matching acquire', async () => {
    const { cache, acquire, disposed } = setup(0);
    cache.release('never acquired');
    await acquire('a');
    cache.release('a');
    cache.release('a');
    await settled();
    expect(disposed).toEqual(['value of a']);
  });

  it('disposes a value that was released before it was ready', async () => {
    const disposed: string[] = [];
    const cache = new RefCache<string>(0, (value) => disposed.push(value));
    let finish: (value: string) => void = () => undefined;
    void cache.acquire('slow', () => new Promise((resolve) => (finish = resolve)));
    cache.release('slow');
    await settled();
    expect(disposed).toEqual([]);

    finish('late value');
    await settled();
    expect(disposed).toEqual(['late value']);
  });

  it('does not keep a failure: the next user tries again', async () => {
    const disposed: string[] = [];
    const cache = new RefCache<string>(0, (value) => disposed.push(value));
    let attempts = 0;
    const create = async () => {
      attempts++;
      if (attempts === 1) throw new Error('first attempt fails');
      return 'second attempt';
    };
    await expect(cache.acquire('a', create)).rejects.toThrow('first attempt fails');
    expect(await cache.acquire('a', create)).toBe('second attempt');
    expect(attempts).toBe(2);

    // The user that saw the failure releases as well; the value lives until the second release.
    cache.release('a');
    await settled();
    expect(disposed).toEqual([]);
    cache.release('a');
    await settled();
    expect(disposed).toEqual(['second attempt']);
  });
});
