import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';

describe('Rng (mulberry32)', () => {
  it('is deterministic for the same seed', () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    for (let i = 0; i < 100; i += 1) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('produces values in [0, 1)', () => {
    const rng = new Rng(7);
    for (let i = 0; i < 1000; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('int() stays in range', () => {
    const rng = new Rng(99);
    for (let i = 0; i < 1000; i += 1) {
      const value = rng.int(6);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(6);
    }
  });

  it('state can be saved and restored', () => {
    const a = new Rng(55);
    a.next();
    a.next();
    const saved = a.getState();
    const expected = [a.next(), a.next(), a.next()];
    a.setState(saved);
    expect([a.next(), a.next(), a.next()]).toEqual(expected);
  });
});
