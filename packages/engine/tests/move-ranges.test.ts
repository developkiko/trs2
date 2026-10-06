import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T } from './fixtures';

// Move ranges come from the shipped .unit files — the ORIGINAL jar data
// (soldier/archer/... identical in 1.0.2 and the 2.5 mod). Open field = tile 18
// (grass, 1 step). Disc size (start excluded) = 2r(r+1).
describe('move ranges on open field (shipped .unit stats)', () => {
  const expected: Array<[number, number, number]> = [
    [T.SOLDIER, 5, 60],
    [T.ARCHER, 5, 60],
    [T.LIZARD, 5, 60],
    [T.WIZARD, 5, 60],
    [T.WISP, 5, 60],
    [T.SPIDER, 6, 84],
    [T.GOLEM, 5, 60],
    [T.CATAPULT, 4, 40],
    [T.WYVERN, 7, 112],
    [T.KING, 5, 60],
    [T.SKELETON, 5, 60],
  ];

  for (const [type, range, disc] of expected) {
    it(`type ${type}: moveRange=${range}, disc=${disc} cells`, () => {
      const engine = makeEngine(makeMap(15, 15, { fill: 18, units: [{ type, faction: 0, x: 7, y: 7 }] }));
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
