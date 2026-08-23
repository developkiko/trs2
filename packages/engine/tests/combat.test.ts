import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T, TILE } from './fixtures';

describe('combat', () => {
  it('soldier vs soldier on snow: 50 damage both ways, counter included', () => {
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
    // base 55 - def 5 - terrain(snow) 0 = 50
    const strikes = result.events.filter((event) => event.type === 'strike') as Array<{ type: 'strike'; damage: number }>;
    expect(strikes).toHaveLength(2); // attack + counter
    expect(strikes[0].damage).toBe(50);
    expect(strikes[1].damage).toBe(50);
    expect(defender.hp).toBe(50);
    expect(attacker.hp).toBe(50);
    expect(attacker.finished).toBe(true);
  });

  it('terrain defence applies (forest +10)', () => {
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
    // 55 - 5 - 10(forest) = 40
    expect(defender.hp).toBe(60);
  });

  it('archer: +20 vs flying, no counter from distance-2 melee units', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.ARCHER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 7, y: 5 },
        { type: T.WYVERN, faction: 1, x: 5, y: 7 },
      ],
    }));
    const archer = engine.units.find((u) => u.type === T.ARCHER)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    const wyvern = engine.units.find((u) => u.type === T.WYVERN)!;

    const vsSoldier = engine.attack(archer.id, soldier.id);
    const strikes1 = vsSoldier.events.filter((event) => event.type === 'strike');
    expect(strikes1).toHaveLength(1); // soldier at distance 2 cannot counter (range 1)
    expect(soldier.hp).toBe(60);      // 45 - 5 - 0

    archer.finished = false; // second test fight in the same turn
    const vsWyvern = engine.attack(archer.id, wyvern.id);
    const strikes2 = vsWyvern.events.filter((event) => event.type === 'strike');
    expect(strikes2).toHaveLength(1); // wyvern range 1 => no counter
    expect(wyvern.hp).toBe(60);       // 45 + 20 - 25 - 0
  });

  it('catapult: min range 3 blocks adjacent targets', () => {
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
    const strikes = result.events.filter((event) => event.type === 'strike');
    expect(strikes).toHaveLength(1); // soldier at distance 3 cannot counter
    expect(far.hp).toBe(45);         // 60 - 5 - 0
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

  it('poison: spider poisons the victim; tick deals 10 at victim turn start', () => {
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

    engine.endTurn(); // faction 1 starts: poison ticks
    const ticked = engine.units.find((u) => u.id === soldier.id)!;
    expect(ticked.hp).toBe(hpAfterFight - 10);
    expect(ticked.poisonTurns).toBe(1);
  });

  it('undead kill: no grave, no XP for the killer', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WYVERN, faction: 0, x: 5, y: 5 },
        { type: T.SKELETON, faction: 1, x: 6, y: 5 },
      ],
    }));
    const wyvern = engine.units.find((u) => u.type === T.WYVERN)!;
    const skeleton = engine.units.find((u) => u.type === T.SKELETON)!;
    skeleton.hp = 50; // ensure the 60-damage strike kills
    const result = engine.attack(wyvern.id, skeleton.id);
    expect(result.events.some((event) => event.type === 'unitDied')).toBe(true);
    expect(engine.graves).toHaveLength(0);
    expect(result.events.some((event) => event.type === 'levelUp')).toBe(false);
    expect(wyvern.exp).toBe(0);
  });

  it('kill XP: 15 exp per victim level, level-up at threshold with +5 maxHp', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const king = engine.units.find((u) => u.type === T.KING)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    king.exp = 90;
    soldier.hp = 50; // 60 - 5 - 5 = 50 damage: exactly lethal
    const result = engine.attack(king.id, soldier.id);
    expect(result.events.some((event) => event.type === 'levelUp' && event.level === 2)).toBe(true);
    expect(king.level).toBe(2);
    expect(king.exp).toBe(5); // 90 + 15 - 100
    expect(king.maxHp).toBe(105);
    expect(engine.graves).toHaveLength(1); // soldier leaves a grave
  });

  it('tile 34 grants +25 attack to the attacker standing on it', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, TILE.SPECIAL_34]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const attacker = engine.units.find((u) => u.faction === 0)!;
    const defender = engine.units.find((u) => u.faction === 1)!;
    engine.attack(attacker.id, defender.id);
    // attacker on 34: 55 + 25; defender on snow: 5 + 0 => 75 damage
    expect(defender.hp).toBe(25);
  });

  it('weaken aura (adjacent golem) strips 10 def from the defender', () => {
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
    // golem 55 atk; defender def 5 + terrain 5, weakened -10 => 0 def => 55 damage
    expect(enemy1.hp).toBe(45);
  });

  it('dodge: son of sky (wyvern) can dodge an attack for 0 damage', () => {
    let dodgedSeed: number | null = null;
    for (let seed = 1; seed <= 64 && dodgedSeed === null; seed += 1) {
      const engine = makeEngine(makeMap(11, 11, {
        units: [
          { type: T.SOLDIER, faction: 0, x: 5, y: 5 },
          { type: T.WYVERN, faction: 1, x: 6, y: 5 },
        ],
      }), { seed });
      const attacker = engine.units.find((u) => u.faction === 0)!;
      const defender = engine.units.find((u) => u.type === T.WYVERN)!;
      const result = engine.attack(attacker.id, defender.id);
      const strike = result.events.find((event) => event.type === 'strike') as { type: 'strike'; damage: number } | undefined;
      if (strike && strike.damage === 0) dodgedSeed = seed;
    }
    expect(dodgedSeed).not.toBeNull();
  });

  it('catapult cannot attack after moving (stationary fire)', () => {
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

  it('crystall cannot attack and cannot be attacked', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.CRYSTALL, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }));
    const crystall = engine.units.find((u) => u.type === T.CRYSTALL)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    expect(engine.getAttackTargets(crystall.id)).toHaveLength(0);
    expect(engine.getAttackTargets(soldier.id).map((unit) => unit.id)).not.toContain(crystall.id);
    expect(engine.attack(soldier.id, crystall.id).ok).toBe(false);
    expect(engine.attack(crystall.id, soldier.id).ok).toBe(false);
  });
});
