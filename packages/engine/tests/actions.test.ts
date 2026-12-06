import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T, TILE, castleOf, villageOf } from './fixtures';

describe('actions', () => {
  it('buy: deducts gold, places on the free castle tile', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [{ type: T.KING, faction: 0, x: 5, y: 6 }],
    }));
    const result = engine.buyUnit(T.SOLDIER, 5, 5);
    expect(result.ok).toBe(true);
    const bought = engine.units.find((unit) => unit.type === T.SOLDIER)!;
    expect(bought.x).toBe(5);
    expect(bought.y).toBe(5);
    expect(engine.gold[0]).toBe(850);
    expect(engine.countUnits(0)).toBe(2);
  });

  it('buy: floods to the nearest free tile when the castle is occupied', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
      ],
    }));
    const result = engine.buyUnit(T.SOLDIER, 5, 5);
    expect(result.ok).toBe(true);
    const bought = engine.units.find((unit) => unit.type === T.SOLDIER)!;
    const manhattan = Math.abs(bought.x - 5) + Math.abs(bought.y - 5);
    expect(manhattan).toBe(1);
  });

  it('buy: rejects skeleton/crystall, second king, insufficient gold and unit cap', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [{ type: T.KING, faction: 0, x: 5, y: 6 }],
    }), { money: 200 });
    expect(engine.buyUnit(T.SKELETON, 5, 5).ok).toBe(false);
    expect(engine.buyUnit(T.CRYSTALL, 5, 5).ok).toBe(false);
    expect(engine.buyUnit(T.KING, 5, 5).ok).toBe(false);   // king already alive
    expect(engine.buyUnit(T.WYVERN, 5, 5).ok).toBe(false); // 1000 > 200 gold
    expect(engine.buyUnit(T.SOLDIER, 5, 5).ok).toBe(true); // 150
    expect(engine.buyUnit(T.SOLDIER, 5, 5).ok).toBe(false); // only 50 gold left
  });

  it('buy: unit cap counts non-skeleton units', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [{ type: T.KING, faction: 0, x: 5, y: 6 }],
    }), { money: 10000, maxUnits: 2 });
    expect(engine.buyUnit(T.SOLDIER, 5, 5).ok).toBe(true); // king + soldier = 2
    expect(engine.buyUnit(T.SOLDIER, 5, 5).ok).toBe(false); // cap reached
  });

  it('king rebuy: data price + 200 per death, capped at 1000 (original MD.java:4298)', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [{ type: T.KING, faction: 0, x: 5, y: 5 }],
    }), { money: 2000 });
    const king = engine.units.find((unit) => unit.type === T.KING)!;
    engine.units.splice(engine.units.indexOf(king), 1);
    engine.kingDeaths[0] = 1;
    expect(engine.getUnitCost(T.KING, 0)).toBe(400); // 200 + 200
    const result = engine.buyUnit(T.KING, 5, 5);
    expect(result.ok).toBe(true);
    expect(engine.gold[0]).toBe(1600);
    engine.units.splice(engine.units.findIndex((unit) => unit.type === T.KING), 1);
    engine.kingDeaths[0] = 5;
    expect(engine.getUnitCost(T.KING, 0)).toBe(1000); // 200 + 5*200 capped at 1000
  });

  it('capture: king takes castles, soldier takes villages', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [
        [2, 2, TILE.CASTLE_NEUTRAL],
        [6, 2, TILE.VILLAGE_NEUTRAL],
      ],
      units: [
        { type: T.KING, faction: 0, x: 2, y: 2 },
        { type: T.SOLDIER, faction: 0, x: 6, y: 2 },
      ],
    }));
    const king = engine.units.find((unit) => unit.type === T.KING)!;
    const soldier = engine.units.find((unit) => unit.type === T.SOLDIER)!;

    expect(engine.capture(king.id).ok).toBe(true);
    expect(engine.tiles[2 * 11 + 2]).toBe(castleOf(0));
    expect(engine.getTileType(engine.tiles[2 * 11 + 2])).toBe(9);
    expect(king.finished).toBe(true);

    expect(engine.capture(soldier.id).ok).toBe(true);
    expect(engine.tiles[2 * 11 + 6]).toBe(villageOf(0));

    // the jar king carries bits 2,3,4 — he may capture villages too;
    // units without bit 3 (archer, golem, ...) may not
    const engine2 = makeEngine(makeMap(11, 11, {
      tiles: [[3, 3, TILE.VILLAGE_NEUTRAL]],
      units: [
        { type: T.ARCHER, faction: 0, x: 3, y: 3 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const archer = engine2.units[0];
    expect(engine2.capture(archer.id).ok).toBe(false);
    expect(engine2.tiles[3 * 11 + 3]).toBe(TILE.VILLAGE_NEUTRAL);
  });

  it('capture: soldier cannot take a castle', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[2, 2, TILE.CASTLE_NEUTRAL]],
      units: [{ type: T.SOLDIER, faction: 0, x: 2, y: 2 }],
    }));
    const soldier = engine.units[0];
    expect(engine.capture(soldier.id).ok).toBe(false);
    expect(engine.tiles[2 * 11 + 2]).toBe(TILE.CASTLE_NEUTRAL);
  });

  it('capture: soldier restores a neutral ruin into an owned village', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, 36]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const soldier = engine.units.find((unit) => unit.x === 5 && unit.y === 5)!;
    const result = engine.capture(soldier.id);
    expect(result.ok).toBe(true);
    expect(engine.tiles[5 * 11 + 5]).toBe(villageOf(0));
    expect(soldier.finished).toBe(true);
  });

  it('end of turn does not auto-capture: occupy is an explicit action', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[2, 2, TILE.VILLAGE_NEUTRAL]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 2, y: 2 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const result = engine.endTurn();
    expect(result.events.some((event) => event.type === 'captured')).toBe(false);
    expect(engine.tiles[2 * 11 + 2]).toBe(TILE.VILLAGE_NEUTRAL);
  });

  it('siege: catapult razes an enemy village to a neutral ruin and finishes', () => {
    const engine = makeEngine(makeMap(13, 13, {
      tiles: [[8, 5, villageOf(1)]],
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 1, y: 1 },
      ],
    }));
    const catapult = engine.units.find((unit) => unit.type === T.CATAPULT)!;
    const result = engine.siege(catapult.id, 8, 5);
    expect(result.ok).toBe(true);
    expect(engine.tiles[5 * 13 + 8]).toBe(36);
    expect(catapult.finished).toBe(true);
    expect(engine.canSiegeTile(catapult.id, 8, 5)).toBe(false); // neutral ruins are not siege targets
  });

  it('siege: cannot target own buildings or castles', () => {
    const engine = makeEngine(makeMap(13, 13, {
      tiles: [[8, 5, villageOf(0)], [5, 8, castleOf(1)]],
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 1, y: 1 },
      ],
    }));
    const catapult = engine.units.find((unit) => unit.type === T.CATAPULT)!;
    expect(engine.siege(catapult.id, 8, 5).ok).toBe(false);       // own village
    expect(engine.canSiegeTile(catapult.id, 5, 8)).toBe(false);   // castles are never siegeable
  });

  it('siege: catapult cannot fire after moving (move or attack, not both)', () => {
    const engine = makeEngine(makeMap(13, 13, {
      tiles: [[8, 5, villageOf(1)]],
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 1, y: 1 },
      ],
    }));
    const catapult = engine.units.find((unit) => unit.type === T.CATAPULT)!;
    expect(engine.moveUnit(catapult.id, 6, 5).ok).toBe(true);
    expect(engine.getSiegeTargets(catapult.id)).toEqual([]);
    expect(engine.canSiegeTile(catapult.id, 8, 5)).toBe(false);
    expect(engine.siege(catapult.id, 8, 5).ok).toBe(false);
  });

  it('snapshot: keeps configurable rules across save/load and DO restores', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [{ type: T.KING, faction: 0, x: 5, y: 5 }],
    }), { maxUnits: 3 });
    const snapshot = engine.getState();
    const restored = makeEngine(makeMap(11, 11, { tiles: [[5, 5, castleOf(0)]], units: [] }));
    restored.restoreSnapshot(snapshot);
    expect(restored.rules.maxUnits).toBe(3);
  });

  it('raise: wizard summons a finished skeleton from an adjacent grave', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WIZARD, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const wizard = engine.units.find((unit) => unit.type === T.WIZARD)!;
    engine.graves.push({ x: 6, y: 5, turnsLeft: 3 });
    const result = engine.raiseSkeleton(wizard.id);
    expect(result.ok).toBe(true);
    const skeleton = engine.units.find((unit) => unit.type === T.SKELETON)!;
    expect(skeleton.x).toBe(6);
    expect(skeleton.y).toBe(5);
    expect(skeleton.finished).toBe(true);
    expect(wizard.finished).toBe(true);
    expect(engine.graves).toHaveLength(0);
    expect(engine.countUnits(0)).toBe(1); // skeleton not counted toward cap
  });

  it('wait: wisp blesses nearby allies with +10 attack (original bit 8 aura)', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WISP, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 0, x: 6, y: 6 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const wisp = engine.units.find((unit) => unit.type === T.WISP)!;
    const ally = engine.units.find((unit) => unit.type === T.SOLDIER && unit.faction === 0)!;
    const result = engine.waitUnit(wisp.id);
    expect(result.ok).toBe(true);
    expect(result.events.some((event) => event.type === 'holyBuffed')).toBe(true);
    expect(ally.attackBonus).toBe(10);
    expect(ally.defenceBonus).toBe(0);
    expect(wisp.finished).toBe(true);
  });

  it('spider does not flee after attacking (no such mechanic in the original)', () => {
    const engine = makeEngine(makeMap(15, 15, {
      units: [
        { type: T.SPIDER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }), { seed: 3 });
    const spider = engine.units.find((unit) => unit.type === T.SPIDER)!;
    const origin = { x: spider.x, y: spider.y };
    const result = engine.attack(spider.id, engine.units.find((unit) => unit.type === T.SOLDIER)!.id);
    expect(result.ok).toBe(true);
    expect(result.events.some((event) => event.type === 'fled')).toBe(false);
    expect(spider.finished).toBe(true);
    expect(spider.x).toBe(origin.x);
    expect(spider.y).toBe(origin.y);
  });

  it('dying on an owned ruin resets it to a neutral ruin', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[6, 5, 120]], // owned ruin of faction 0
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const king = engine.units.find((unit) => unit.type === T.KING)!;
    const soldier = engine.units.find((unit) => unit.type === T.SOLDIER)!;
    soldier.hp = 10;
    const result = engine.attack(king.id, soldier.id);
    expect(result.events.some((event) => event.type === 'razed')).toBe(true);
    expect(engine.tiles[5 * 11 + 6]).toBe(36);
  });
});
