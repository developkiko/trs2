import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T, TILE } from './fixtures';

describe('movement', () => {
  it('soldier reaches a manhattan-diamond on open snow (range 4)', () => {
    const engine = makeEngine(makeMap(11, 11, { units: [{ type: T.SOLDIER, faction: 0, x: 5, y: 5 }] }));
    const unit = engine.units[0];
    const { reachable } = engine.computeReachable(unit.id);
    let count = 0;
    for (const column of reachable) for (const cell of column) if (cell) count += 1;
    // range 4 on uniform cost-1 terrain => manhattan disc 41 incl. start; start excluded => 40
    expect(count).toBe(40);
    expect(reachable[5][1]).toBe(true);   // 4 north
    expect(reachable[9][5]).toBe(true);   // 4 east
    expect(reachable[5][10]).toBe(false); // distance 5: beyond range
    expect(reachable[5][5]).toBe(false);  // start excluded
  });

  it('forest costs 2 steps and shrinks the reachable area', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[4, 5, TILE.FOREST], [5, 5, TILE.FOREST], [6, 5, TILE.FOREST], [7, 5, TILE.FOREST]],
      units: [{ type: T.SOLDIER, faction: 0, x: 3, y: 5 }],
    }));
    const unit = engine.units[0];
    const { cost, reachable } = engine.computeReachable(unit.id);
    expect(cost[4][5]).toBe(2);
    expect(cost[5][5]).toBe(4); // range exhausted
    expect(reachable[6][5]).toBe(false); // would cost 6 > range 4
  });

  it('water costs 3 steps for anyone, floating crosses it for 1, wyvern flies over enemies', () => {
    const waterMap = makeMap(11, 11, {
      tiles: Array.from({ length: 11 }, (_, y) => [5, y, TILE.WATER] as [number, number, number]),
      units: [
        { type: T.SOLDIER, faction: 0, x: 4, y: 5 },
        { type: T.LIZARD, faction: 0, x: 4, y: 8 },
        { type: T.CRYSTALL, faction: 0, x: 4, y: 2 },
      ],
    });
    const engine = makeEngine(waterMap);
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    const lizard = engine.units.find((u) => u.type === T.LIZARD)!;
    const crystall = engine.units.find((u) => u.type === T.CRYSTALL)!;

    // original rule: water is passable terrain at 3 steps per tile
    const soldierReach = engine.computeReachable(soldier.id);
    expect(soldierReach.reachable[5][5]).toBe(true);   // steps into water (3 <= 4)
    expect(soldierReach.cost[5][5]).toBe(3);
    expect(soldierReach.reachable[6][5]).toBe(true);   // water + one snow tile = 4
    expect(soldierReach.cost[6][5]).toBe(4);

    // lizard has no water movement discount in the original (combat bonus only)
    const lizardReach = engine.computeReachable(lizard.id);
    expect(lizardReach.reachable[5][8]).toBe(true);
    expect(lizardReach.cost[5][8]).toBe(3);

    // crystall floats: water costs it 1 step
    const crystallReach = engine.computeReachable(crystall.id);
    expect(crystallReach.cost[5][2]).toBe(1);

    const engine2 = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WYVERN, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const wyvern = engine2.units.find((u) => u.type === T.WYVERN)!;
    const reach2 = engine2.computeReachable(wyvern.id);
    expect(reach2.reachable[7][5]).toBe(true);
    expect(engine2.findPath(wyvern.id, 7, 5)).not.toBeNull();
  });

  it('allies are passable but cannot host the destination; enemies block ground units', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 0, x: 6, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 5, y: 7 },
      ],
    }));
    const mover = engine.units.find((u) => u.x === 5 && u.y === 5)!;
    const reach = engine.computeReachable(mover.id);
    expect(reach.reachable[6][5]).toBe(true);   // ally tile is valid transit
    expect(reach.reachable[5][7]).toBe(false);  // enemy tile blocks ground movement
    expect(engine.findPath(mover.id, 6, 5)).toBeNull(); // cannot END on ally
    expect(engine.findPath(mover.id, 5, 6)).not.toBeNull();
  });

  it('poison reduces range by 1 and weaken aura by 2', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.GOLEM, faction: 1, x: 5, y: 6 },
      ],
    }));
    const soldier = engine.units.find((u) => u.faction === 0)!;
    soldier.poisonTurns = 2;
    let count = 0;
    for (const column of engine.computeReachable(soldier.id).reachable) for (const cell of column) if (cell) count += 1;
    // range 1 (4 - 1 poison - 2 weaken): 4 tiles, but the golem's tile itself is blocked => 3
    expect(count).toBe(3);
  });

  it('path is contiguous, starts at unit position, and respects cost budget', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[6, 5, TILE.FOREST], [6, 6, TILE.FOREST]],
      units: [{ type: T.SOLDIER, faction: 0, x: 5, y: 5 }],
    }));
    const unit = engine.units[0];
    const path = engine.findPath(unit.id, 7, 7)!;
    expect(path).not.toBeNull();
    expect(path[0]).toEqual({ x: 5, y: 5 });
    expect(path[path.length - 1]).toEqual({ x: 7, y: 7 });
    for (let i = 1; i < path.length; i += 1) {
      const dx = Math.abs(path[i].x - path[i - 1].x);
      const dy = Math.abs(path[i].y - path[i - 1].y);
      expect(dx + dy).toBe(1);
    }
  });

  it('moveUnit validates and applies the move', () => {
    const engine = makeEngine(makeMap(11, 11, { units: [{ type: T.SOLDIER, faction: 0, x: 5, y: 5 }] }));
    const unit = engine.units[0];
    const far = engine.moveUnit(unit.id, 10, 10);
    expect(far.ok).toBe(false);
    const ok = engine.moveUnit(unit.id, 7, 5);
    expect(ok.ok).toBe(true);
    expect(unit.x).toBe(7);
    expect(unit.moved).toBe(true);
    expect(engine.moveUnit(unit.id, 8, 5).ok).toBe(false); // already moved
  });

  it('crystall crosses water at cost 1', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[6, 5, TILE.WATER]],
      units: [{ type: T.CRYSTALL, faction: 0, x: 5, y: 5 }],
    }));
    const unit = engine.units[0];
    const reach = engine.computeReachable(unit.id);
    expect(reach.reachable[6][5]).toBe(true);  // water tile itself
    expect(reach.cost[6][5]).toBe(1);         // floating units pay 1 step in water
    expect(reach.reachable[7][5]).toBe(true);  // and keep going across it
    expect(reach.cost[7][5]).toBe(2);
  });

  it('mountains are impassable for crystall (original unitType 11 rule)', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: Array.from({ length: 11 }, (_, y) => [6, y, TILE.MOUNTAIN] as [number, number, number]),
      units: [{ type: T.CRYSTALL, faction: 0, x: 5, y: 5 }],
    }));
    const unit = engine.units[0];
    const reach = engine.computeReachable(unit.id);
    expect(reach.reachable[6][5]).toBe(false); // mountain wall
    expect(reach.reachable[7][5]).toBe(false); // no path through the wall (crystall range 6, detour 8)
    expect(reach.reachable[5][6]).toBe(true);  // moves freely along the wall
  });

  it('cancelMove returns the unit to its origin', () => {
    const engine = makeEngine(makeMap(11, 11, { units: [{ type: T.SOLDIER, faction: 0, x: 5, y: 5 }] }));
    const unit = engine.units[0];
    expect(engine.moveUnit(unit.id, 7, 5).ok).toBe(true);
    expect(unit.x).toBe(7);
    expect(unit.moved).toBe(true);
    const result = engine.cancelMove(unit.id);
    expect(result.ok).toBe(true);
    expect(unit.x).toBe(5);
    expect(unit.y).toBe(5);
    expect(unit.moved).toBe(false);
    // unit can move again after the cancel
    expect(engine.moveUnit(unit.id, 5, 7).ok).toBe(true);
    // waiting ends the unit — nothing to cancel anymore
    engine.cancelMove(unit.id);
    unit.finished = true;
    expect(engine.cancelMove(unit.id).ok).toBe(false);
  });
});
