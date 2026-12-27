import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getLocalStorage,
  getSessionStorage,
  readStorage,
  removeStorage,
  writeStorage,
  type StorageLike,
} from '../storage';

function makeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const storage: StorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
  return { storage, map };
}

const throwingStorage: StorageLike = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('storage helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads, writes, and removes values through the injected storage', () => {
    const { storage, map } = makeStorage({ existing: '1' });
    expect(readStorage(storage, 'existing')).toBe('1');
    expect(readStorage(storage, 'missing')).toBeNull();
    writeStorage(storage, 'next', '2');
    expect(map.get('next')).toBe('2');
    removeStorage(storage, 'existing');
    expect(map.has('existing')).toBe(false);
  });

  it('swallows storage exceptions and treats missing storage as null', () => {
    expect(readStorage(null, 'k')).toBeNull();
    expect(readStorage(throwingStorage, 'k')).toBeNull();
    expect(() => writeStorage(throwingStorage, 'k', 'v')).not.toThrow();
    expect(() => removeStorage(throwingStorage, 'k')).not.toThrow();
  });

  it('returns null when browser storage globals are unavailable', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(getLocalStorage()).toBeNull();
    expect(getSessionStorage()).toBeNull();
  });

  it('returns the global storages when available', () => {
    const local = makeStorage().storage;
    const session = makeStorage().storage;
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('window', { sessionStorage: session });
    expect(getLocalStorage()).toBe(local);
    expect(getSessionStorage()).toBe(session);
  });
});
