import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T } from './fixtures';

// Move ranges come from the shipped .unit files (AE2RM mod balance) —
// these are the stats the engine actually plays with.
// Disc size (open field, start excluded) = 2r(r+1).
describe('move ranges on open field (shipped .unit stats)', () => {
  const expected: Array<[number, number, number]> = [
    [T.SOLDIER, 4, 40],
    [T.ARCHER, 4, 40],
    [T.LIZARD, 4, 40],
    [T.WIZARD, 4, 40],
    [T.WISP, 4, 40],
    [T.SPIDER, 6, 84],
    [T.GOLEM, 5, 60],
    [T.CATAPULT, 3, 24],
    [T.WYVERN, 6, 84],
    [T.KING, 4, 40],
    [T.SKELETON, 3, 24],
  ];

  for (const [type, range, disc] of expected) {
    it(`type ${type}: moveRange=${range}, disc=${disc} cells`, () => {
      const engine = makeEngine(makeMap(15, 15, { units: [{ type, faction: 0, x: 7, y: 7 }] }));
      const unit = engine.units[0];
      const data = engine.getUnitData(type);
      expect(data?.moveRange).toBe(range);
      const { reachable } = engine.computeReachable(unit.id);
      let count = 0;
      for (const column of reachable) for (const cell of column) if (cell) count += 1;
      expect(count).toBe(disc);
    });
  }
});
