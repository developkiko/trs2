import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T, TILE, castleOf, castleOf as castle, makeSetup } from './fixtures';
import { GameEngine } from '../src';
import { loadTileset, loadUnitDataByType } from './fixtures';

describe('victory conditions', () => {
  it('kings mode: N king kills finish the match', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 6, y: 5 },
      ],
    }), { victory: { mode: 'kings', kills: 1 } });
    const k0 = engine.units.find((u) => u.faction === 0)!;
    const k1 = engine.units.find((u) => u.faction === 1)!;
    k1.hp = 10;
    engine.attack(k0.id, k1.id);
    expect(engine.status).toBe('finished');
    expect(engine.winnerTeam).toBe(1);
    expect(engine.getState().kingKills[0]).toBe(1);
  });

  it('kings mode with kills=2 needs two kills', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castle(0)], [6, 5, castle(1)]],
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 6, y: 5 },
      ],
    }), { victory: { mode: 'kings', kills: 2 } });
    const k0 = engine.units.find((u) => u.faction === 0)!;
    const k1 = engine.units.find((u) => u.faction === 1)!;
    k1.hp = 10;
    engine.attack(k0.id, k1.id);
    expect(engine.status).toBe('running'); // 1 kill, need 2

    // red revives its king on its own castle, blue kills again (adjacent)
    engine.endTurn(); // -> red
    engine.gold[1] = 10000;
    expect(engine.buyUnit(T.KING, 6, 5).ok).toBe(true);
    engine.endTurn(); // -> blue
    const k1b = engine.units.find((u) => u.faction === 1 && u.type === T.KING)!;
    k1b.hp = 10;
    const result = engine.attack(k0.id, k1b.id);
    expect(result.ok).toBe(true);
    expect(engine.status).toBe('finished');
    expect(engine.winnerTeam).toBe(1);
  });

  it('castles mode: capturing every enemy castle wins', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [
        [2, 2, castle(0)],
        [8, 2, castle(1)],
      ],
      units: [
        { type: T.KING, faction: 0, x: 2, y: 2 },
        { type: T.KING, faction: 1, x: 8, y: 6 },
      ],
    }), { victory: { mode: 'castles', kills: 0 } });
    const k0 = engine.units.find((u) => u.faction === 0)!;
    expect(engine.status).toBe('running'); // two castle owners at start

    // walk the king to the red castle step by step and capture it
    for (let x = 3; x <= 8; x += 1) {
      k0.moved = false; // test shortcut: restore movement budget
      expect(engine.moveUnit(k0.id, x, 2).ok).toBe(true);
    }
    const captured = engine.capture(k0.id);
    expect(captured.ok).toBe(true);
    expect(engine.status).toBe('finished');
    expect(engine.winnerTeam).toBe(1);
  });

  it('default mode keeps classic elimination', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 6, y: 5 },
      ],
    }));
    const k0 = engine.units.find((u) => u.faction === 0)!;
    const k1 = engine.units.find((u) => u.faction === 1)!;
    k1.hp = 10;
    engine.attack(k0.id, k1.id);
    expect(engine.status).toBe('finished');
    expect(engine.winnerTeam).toBe(1);
  });

  it('snapshot round-trips kingKills and victory', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 6, y: 5 },
      ],
    }), { victory: { mode: 'both', kills: 3 } });
    const state = engine.getState();
    const restored = GameEngine.fromSnapshot(
      { ...state, kingKills: state.kingKills, victory: state.victory },
      { tileset: loadTileset(), unitDataByType: loadUnitDataByType() },
    );
    expect(restored.getState().victory).toEqual({ mode: 'both', kills: 3 });
    expect(restored.getState().kingKills).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('road movement (item 16 regression)', () => {
  it('soldier walks a full road strip: 4 tiles deep', () => {
    // horizontal road strip across grass
    const tiles: Array<[number, number, number]> = [];
    for (let x = 0; x < 11; x += 1) tiles.push([x, 5, TILE.ROAD]);
    const engine = makeEngine(makeMap(11, 11, { tiles, units: [{ type: T.SOLDIER, faction: 0, x: 2, y: 5 }] }));
    const soldier = engine.units[0];
    const { cost, reachable } = engine.computeReachable(soldier.id);
    expect(cost[3][5]).toBe(1);
    expect(cost[4][5]).toBe(2);
    expect(cost[6][5]).toBe(4);
    expect(reachable[6][5]).toBe(true);
    expect(reachable[7][5]).toBe(false); // 5th road tile is beyond range 4
  });

  it('bought soldier on an empty castle keeps full range through the road', () => {
    const tiles: Array<[number, number, number]> = [[5, 5, castleOf(0)]];
    for (let x = 6; x < 11; x += 1) tiles.push([x, 5, TILE.ROAD]);
    const engine = makeEngine(makeMap(11, 11, { tiles, units: [{ type: T.SOLDIER, faction: 1, x: 1, y: 1 }] }), { money: 500 });
    expect(engine.buyUnit(T.SOLDIER, 5, 5).ok).toBe(true);
    const bought = engine.units.find((u) => u.faction === 0)!;
    const { cost } = engine.computeReachable(bought.id);
    // castle tile cost 1, each road tile cost 1 -> 4 road tiles reachable
    expect(cost[6][5]).toBe(1);
    expect(cost[9][5]).toBe(4);
    expect(engine.findPath(bought.id, 9, 5)).not.toBeNull();
  });

  it('mountains (cost 3) cap depth, not block', () => {
    const tiles: Array<[number, number, number]> = [[6, 5, TILE.MOUNTAIN]];
    const engine = makeEngine(makeMap(11, 11, { tiles, units: [{ type: T.SOLDIER, faction: 0, x: 5, y: 5 }] }));
    const soldier = engine.units[0];
    const { cost, reachable } = engine.computeReachable(soldier.id);
    expect(cost[6][5]).toBe(3);
    expect(reachable[6][5]).toBe(true);
    expect(reachable[7][5]).toBe(true);  // 3 + 1 = 4 = range
    expect(reachable[8][5]).toBe(false); // 3 + 1 + 1 = 5 > 4
    expect(reachable[9][5]).toBe(false); // would cost 6
    // and the classic original rule: one mountain is crossable, two never
    const wall: Array<[number, number, number]> = [[6, 5, TILE.MOUNTAIN], [7, 5, TILE.MOUNTAIN], [8, 5, TILE.MOUNTAIN]];
    const engine2 = makeEngine(makeMap(11, 11, { tiles: wall, units: [{ type: T.SOLDIER, faction: 0, x: 5, y: 5 }] }));
    const reach2 = engine2.computeReachable(engine2.units[0].id);
    expect(reach2.reachable[6][5]).toBe(true);  // first mountain
    expect(reach2.reachable[7][5]).toBe(false); // second mountain: 3+3=6 > 4
  });
});
