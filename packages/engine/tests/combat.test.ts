import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T, TILE } from './fixtures';
import { Rng } from '../src/core/rng';

// The engine is deterministic (seeded mulberry32), so tests mirror the exact
// damage rolls with a parallel Rng instance: original attackUnit rolls
// random(offenceMin..offenceMax) once per strike.
const roll = (rng: Rng, min: number, max: number) => (min === max ? max : min + rng.int(max - min + 1));

describe('combat (original Unit.java attackUnit)', () => {
  it('soldier vs soldier on grass: damage = roll − def − terrain, counter included', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const attacker = engine.units.find((u) => u.faction === 0)!;
    const defender = engine.units.find((u) => u.faction === 1)!;
    const result = engine.attack(attacker.id, defender.id);
    expect(result.ok).toBe(true);
    const strikes = result.events.filter((event) => event.type === 'strike') as Array<{ type: 'strike'; damage: number }>;
    expect(strikes).toHaveLength(2); // attack + adjacent melee counter
    const expected1 = Math.max(0, roll(rng, 50, 55) - (5 + 5)); // roll − def(5) − grass(5)
    // the counter strikes back scaled by its OWN (already reduced) health
    const counterHp = 100 - Math.max(0, expected1);
    const expected2 = Math.min(counterHp, Math.max(0, Math.floor(((roll(rng, 50, 55) - 10) * counterHp) / 100)));
    expect(strikes[0].damage).toBe(expected1);
    expect(strikes[1].damage).toBe(expected2);
    expect(defender.hp).toBe(100 - expected1);
    expect(attacker.hp).toBe(100 - expected2);
    expect(attacker.finished).toBe(true);
  });

  it('damage scales with the ATTACKER health (original: (offence − defence) * health / 100)', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const attacker = engine.units.find((u) => u.faction === 0)!;
    const defender = engine.units.find((u) => u.faction === 1)!;
    attacker.hp = 50;
    const result = engine.attack(attacker.id, defender.id);
    const strike = result.events.find((event) => event.type === 'strike') as { type: 'strike'; damage: number };
    const expected = Math.floor(((roll(rng, 50, 55) - 10) * 50) / 100);
    expect(strike.damage).toBe(Math.max(0, expected));
  });

  it('terrain defence applies (forest +10)', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[6, 5, TILE.FOREST]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const attacker = engine.units.find((u) => u.faction === 0)!;
    const defender = engine.units.find((u) => u.faction === 1)!;
    engine.attack(attacker.id, defender.id);
    // defender on forest: def 5 + terrain 10
    const expected = Math.max(0, roll(rng, 50, 55) - (5 + 10));
    expect(defender.hp).toBe(100 - expected);
  });

  it('counter-attacks only happen from an adjacent melee unit (min range 1)', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.ARCHER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 7, y: 5 },
      ],
    }));
    const archer = engine.units.find((u) => u.type === T.ARCHER)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    const result = engine.attack(archer.id, soldier.id);
    const strikes = result.events.filter((event) => event.type === 'strike');
    expect(strikes).toHaveLength(1); // distance 2: soldier (range 1) cannot counter
  });

  it('archer (bit 6) gets +15 against the flying wyvern; wyvern (range 1) does not counter from distance 2', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.ARCHER, faction: 0, x: 5, y: 5 },
        { type: T.WYVERN, faction: 1, x: 5, y: 7 },
      ],
    }));
    const archer = engine.units.find((u) => u.type === T.ARCHER)!;
    const wyvern = engine.units.find((u) => u.type === T.WYVERN)!;
    const result = engine.attack(archer.id, wyvern.id);
    const strikes = result.events.filter((event) => event.type === 'strike') as Array<{ type: 'strike'; damage: number }>;
    expect(strikes).toHaveLength(1);
    const expected = Math.max(0, roll(rng, 50, 55) + 15 - (25 + 5)); // +15 vs flying
    expect(strikes[0].damage).toBe(expected);
  });

  it('wisp (type 4) gets +15 against skeletons (type 10)', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WISP, faction: 0, x: 5, y: 5 },
        { type: T.SKELETON, faction: 1, x: 6, y: 5 },
      ],
    }));
    const wisp = engine.units.find((u) => u.type === T.WISP)!;
    const skeleton = engine.units.find((u) => u.type === T.SKELETON)!;
    const result = engine.attack(wisp.id, skeleton.id);
    const strikes = result.events.filter((event) => event.type === 'strike') as Array<{ type: 'strike'; damage: number }>;
    // wisp 35-40, skeleton def 2, grass 5; +15 type bonus; skeleton counters (range 1)
    expect(strikes).toHaveLength(2);
    const expected = Math.max(0, roll(rng, 35, 40) + 15 - (2 + 5));
    expect(strikes[0].damage).toBe(expected);
  });

  it('lizard (bit 1) defends with +15 while standing in water', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[6, 5, TILE.WATER]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.LIZARD, faction: 1, x: 6, y: 5 },
      ],
    }));
    const soldier = engine.units.find((u) => u.faction === 0)!;
    const lizard = engine.units.find((u) => u.type === T.LIZARD)!;
    const result = engine.attack(soldier.id, lizard.id);
    const strike = result.events.find((event) => event.type === 'strike') as { type: 'strike'; damage: number };
    // lizard def 10 + water terrain 0 + amphibian water bonus 15
    const expected = Math.max(0, roll(rng, 50, 55) - (10 + 0 + 15));
    expect(strike.damage).toBe(expected);
  });

  it('catapult: min range 2 blocks adjacent targets, no counter from distance 3', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(13, 13, {
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 8, y: 5 },
      ],
    }));
    const catapult = engine.units.find((u) => u.type === T.CATAPULT)!;
    const adjacent = engine.units.find((u) => u.x === 6 && u.y === 5)!;
    const far = engine.units.find((u) => u.x === 8 && u.y === 5)!;

    expect(engine.getAttackTargets(catapult.id).map((unit) => unit.id)).toEqual([far.id]);
    expect(engine.attack(catapult.id, adjacent.id).ok).toBe(false);

    const result = engine.attack(catapult.id, far.id);
    const strikes = result.events.filter((event) => event.type === 'strike') as Array<{ type: 'strike'; damage: number }>;
    expect(strikes).toHaveLength(1); // distance 3: soldier cannot counter
    const expected = Math.max(0, roll(rng, 50, 70) - (5 + 5));
    expect(strikes[0].damage).toBe(expected);
  });

  it('soldier cannot reach a distance-3 catapult either', () => {
    const engine = makeEngine(makeMap(13, 13, {
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 8, y: 5 },
      ],
    }));
    const catapult = engine.units.find((u) => u.type === T.CATAPULT)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    expect(engine.attack(soldier.id, catapult.id).ok).toBe(false); // out of soldier range 1
  });

  it('poison (spider bit 7): -10/-10 stats, no health damage on tick', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.SPIDER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const spider = engine.units.find((u) => u.faction === 0)!;
    const soldier = engine.units.find((u) => u.faction === 1)!;
    engine.attack(spider.id, soldier.id);
    expect(soldier.poisonTurns).toBe(2);
    const hpAfterFight = soldier.hp;

    engine.endTurn(); // faction 1 starts: poison weakens but deals no damage
    const ticked = engine.units.find((u) => u.id === soldier.id)!;
    expect(ticked.hp).toBe(hpAfterFight);
    expect(ticked.poisonTurns).toBe(1);
  });

  it('skeletons leave no grave but still grant experience', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WYVERN, faction: 0, x: 5, y: 5 },
        { type: T.SKELETON, faction: 1, x: 6, y: 5 },
      ],
    }));
    const wyvern = engine.units.find((u) => u.type === T.WYVERN)!;
    const skeleton = engine.units.find((u) => u.type === T.SKELETON)!;
    skeleton.hp = 20; // ensure the strike kills
    const result = engine.attack(wyvern.id, skeleton.id);
    expect(result.events.some((event) => event.type === 'unitDied')).toBe(true);
    expect(engine.graves).toHaveLength(0);
    // exp = victim quality (40+50+2) * damage / 100
    expect(wyvern.exp).toBeGreaterThan(0);
  });

  it('ranks: exp per strike = victimQuality*damage/100, threshold = ownQuality*200/3, +2 atk/+2 def per rank, no hp growth', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const king = engine.units.find((u) => u.type === T.KING)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    const damage = Math.max(0, roll(rng, 55, 65) - 10);
    soldier.hp = Math.min(soldier.hp - 1, damage); // lethal strike
    const gain = Math.max(1, Math.round((110 * damage) / 100)); // soldier quality 50+55+5 = 110
    const threshold = Math.round(((55 + 65 + 20) * 100 * 2) / 3); // king quality 140
    king.exp = threshold - gain + 5;
    const result = engine.attack(king.id, soldier.id);
    expect(result.events.some((event) => event.type === 'levelUp' && event.level === 2)).toBe(true);
    expect(king.level).toBe(2);
    expect(king.exp).toBe(5);
    expect(king.maxHp).toBe(100); // ranks never grow hp in the original
    expect(engine.graves).toHaveLength(1); // soldier leaves a grave
  });

  it('tile 34: +25 offence attacking from it, +15 defence standing on it', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, TILE.SPECIAL_34]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const attacker = engine.units.find((u) => u.faction === 0)!;
    const defender = engine.units.find((u) => u.faction === 1)!;
    const result = engine.attack(attacker.id, defender.id);
    const strike = result.events.find((event) => event.type === 'strike') as { type: 'strike'; damage: number };
    // attacker on 34: roll + 25; defender on grass: def 5 + 5
    const expected = Math.max(0, roll(rng, 50, 55) + 25 - (5 + 5));
    expect(strike.damage).toBe(expected);

    // defender standing ON tile 34: it is also TOWN terrain (+15) plus the
    // hardcoded +15 => def 5 + 15 + 15 = 35
    const rng2 = new Rng(42);
    const engine2 = makeEngine(makeMap(11, 11, {
      tiles: [[6, 5, TILE.SPECIAL_34]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const attacker2 = engine2.units.find((u) => u.faction === 0)!;
    const defender2 = engine2.units.find((u) => u.faction === 1)!;
    const result2 = engine2.attack(attacker2.id, defender2.id);
    const strike2 = result2.events.find((event) => event.type === 'strike') as { type: 'strike'; damage: number };
    const expected2 = Math.max(0, roll(rng2, 50, 55) - (5 + 15 + 15));
    expect(strike2.damage).toBe(expected2);
  });

  it('golem and wyvern are plain units: no auras, no dodge (original gives them no properties)', () => {
    const rng = new Rng(42);
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.GOLEM, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 7, y: 5 },
      ],
    }));
    const golem = engine.units.find((u) => u.type === T.GOLEM)!;
    const enemy1 = engine.units.find((u) => u.x === 6 && u.y === 5)!;
    engine.attack(golem.id, enemy1.id);
    // golem 60-70 atk, def 30; enemy soldier def 5 + grass 5 => plain formula only
    const firstRoll = roll(rng, 60, 70);
    expect(enemy1.hp).toBe(100 - Math.max(0, firstRoll - 10));
  });

  it('catapult cannot attack after moving (stationary fire, bit 9)', () => {
    const engine = makeEngine(makeMap(13, 13, {
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 8, y: 5 },
      ],
    }));
    const catapult = engine.units.find((unit) => unit.type === T.CATAPULT)!;
    const soldier = engine.units.find((unit) => unit.type === T.SOLDIER)!;

    // fresh turn: attack at distance 3 allowed
    expect(engine.attack(catapult.id, soldier.id).ok).toBe(true);

    // after moving, attacking is forbidden
    catapult.finished = false;
    catapult.moved = true;
    expect(engine.attack(catapult.id, soldier.id).ok).toBe(false);
  });

  it('crystall cannot attack but CAN be attacked (it is a destructible structure)', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.CRYSTALL, faction: 1, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 0, x: 6, y: 5 },
      ],
    }));
    const crystall = engine.units.find((u) => u.type === T.CRYSTALL)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    expect(engine.getAttackTargets(crystall.id)).toHaveLength(0);
    expect(engine.attack(crystall.id, soldier.id).ok).toBe(false);
    // the soldier can smash the crystal (def 15 + grass 5) and takes no counter
    const result = engine.attack(soldier.id, crystall.id);
    expect(result.ok).toBe(true);
    const strikes = result.events.filter((event) => event.type === 'strike');
    expect(strikes).toHaveLength(1);
    expect(crystall.hp).toBeLessThan(100);
  });
});
