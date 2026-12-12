interface Entry<V> {
  value: Promise<V> | undefined;
  users: number;
}

/**
 * Shares one value per key between its users and keeps a bounded number of unused values for
 * reuse. A value in use is never disposed: the URL of a map that some filter still references
 * must stay valid, however many other maps were made since.
 */
export class RefCache<V> {
  // A Map iterates in insertion order, and every touch re-inserts, so it runs from the least to
  // the most recently used entry.
  private readonly entries = new Map<string, Entry<V>>();
  private readonly idleLimit: number;
  private readonly dispose: (value: V) => void;

  constructor(idleLimit: number, dispose: (value: V) => void) {
    this.idleLimit = idleLimit;
    this.dispose = dispose;
  }

  acquire(key: string, create: () => Promise<V>): Promise<V> {
    const entry = this.entries.get(key) ?? { value: undefined, users: 0 };
    let value = entry.value;
    if (!value) {
      const created = create();
      // A failure is not kept, the next user of the key tries again. The entry itself stays:
      // the users that saw the failure will still release it.
      created.catch(() => {
        if (entry.value === created) entry.value = undefined;
      });
      entry.value = value = created;
    }
    entry.users++;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return value;
  }

  release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry || entry.users === 0) return;
    entry.users--;
    this.entries.delete(key);
    this.entries.set(key, entry);

    let idle = 0;
    for (const other of this.entries.values()) if (other.users === 0) idle++;
    for (const [otherKey, other] of this.entries) {
      if (idle <= this.idleLimit) break;
      if (other.users > 0) continue;
      this.entries.delete(otherKey);
      other.value?.then(this.dispose, () => undefined);
      idle--;
    }
  }
}
