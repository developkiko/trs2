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

  it('king rebuy costs 400 + 200 per death', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [{ type: T.KING, faction: 0, x: 5, y: 5 }],
    }), { money: 1000 });
    const king = engine.units.find((unit) => unit.type === T.KING)!;
    engine.units.splice(engine.units.indexOf(king), 1);
    engine.kingDeaths[0] = 1;
    expect(engine.getUnitCost(T.KING, 0)).toBe(600);
    const result = engine.buyUnit(T.KING, 5, 5);
    expect(result.ok).toBe(true);
    expect(engine.gold[0]).toBe(400);
  });

  it('capture: king takes castles and villages, soldier only villages', () => {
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

  it('auto-capture at end of turn for units standing on capturable buildings', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[2, 2, TILE.VILLAGE_NEUTRAL]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 2, y: 2 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const result = engine.endTurn();
    expect(result.events.some((event) => event.type === 'captured')).toBe(true);
    expect(engine.tiles[2 * 11 + 2]).toBe(villageOf(0));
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

  it('siege: cannot target own buildings', () => {
    const engine = makeEngine(makeMap(13, 13, {
      tiles: [[8, 5, villageOf(0)]],
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 1, y: 1 },
      ],
    }));
    const catapult = engine.units.find((unit) => unit.type === T.CATAPULT)!;
    expect(engine.siege(catapult.id, 8, 5).ok).toBe(false);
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

  it('repairRuin: skilled units restore a neutral ruin to a village', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, 36]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const soldier = engine.units.find((unit) => unit.x === 5 && unit.y === 5)!;
    const result = engine.repairRuin(soldier.id);
    expect(result.ok).toBe(true);
    expect(engine.tiles[5 * 11 + 5]).toBe(37);
    expect(soldier.finished).toBe(true);
  });

  it('repairRuin: archer lacks the skill', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, 36]],
      units: [
        { type: T.ARCHER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const archer = engine.units.find((unit) => unit.x === 5 && unit.y === 5)!;
    expect(engine.repairRuin(archer.id).ok).toBe(false);
  });

  it('healAlly: wizard heals an adjacent wounded ally for 15 and finishes', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WIZARD, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 0, x: 6, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const wizard = engine.units.find((unit) => unit.type === T.WIZARD)!;
    const ally = engine.units.find((unit) => unit.type === T.SOLDIER && unit.faction === 0)!;
    ally.hp = 60;
    const result = engine.healAlly(wizard.id, ally.id);
    expect(result.ok).toBe(true);
    expect(ally.hp).toBe(75);
    expect(wizard.finished).toBe(true);
  });

  it('repairSelf: 20 gold for +30 hp on an owned building', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }), { money: 100 });
    const soldier = engine.units.find((unit) => unit.x === 5 && unit.y === 5)!;
    soldier.hp = 40;
    const result = engine.repairSelf(soldier.id);
    expect(result.ok).toBe(true);
    expect(soldier.hp).toBe(70);
    expect(engine.gold[0]).toBe(80);
    expect(soldier.finished).toBe(true);
  });

  it('wait: wisp buffs nearby allies when waiting', () => {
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
    expect(ally.attackBonus).toBe(15);
    expect(wisp.finished).toBe(true);
  });

  it('flee: spider flees after attacking', () => {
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
    expect(result.events.some((event) => event.type === 'fled')).toBe(true);
    expect(spider.finished).toBe(true);
    const moved = spider.x !== origin.x || spider.y !== origin.y;
    expect(moved).toBe(true);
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
    // king 60 atk vs soldier def 5 + ruin terrain 15 = 40 dmg: kill on the ruin tile
    expect(result.events.some((event) => event.type === 'razed')).toBe(true);
    expect(engine.tiles[5 * 11 + 6]).toBe(36);
  });
});
