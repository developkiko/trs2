import { describe, expect, it } from 'vitest';
import { makeEngine, makeMap, T, castleOf, villageOf } from './fixtures';

describe('turn & economy', () => {
  it('income: +30 per owned village, +50 per owned castle, 0 for ruins', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [
        [2, 2, castleOf(0)],
        [3, 2, villageOf(0)],
        [4, 2, villageOf(0)],
        [6, 2, castleOf(1)],
      ],
      units: [{ type: T.KING, faction: 0, x: 2, y: 3 }],
    }));
    expect(engine.getIncome(0)).toBe(30 + 30 + 50);
    expect(engine.getIncome(1)).toBe(50);
    const result = engine.endTurn();
    const incomeEvent = result.events.find((event) => event.type === 'income');
    expect(incomeEvent).toMatchObject({ faction: 1, amount: 50 });
  });

  it('heal: +20 per turn on own castle and on any village tile', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [
        [2, 2, castleOf(0)],
        [4, 2, villageOf(1)],
      ],
      units: [
        { type: T.SOLDIER, faction: 0, x: 2, y: 2 },
        { type: T.KING, faction: 1, x: 9, y: 9 },
        { type: T.SOLDIER, faction: 1, x: 4, y: 2 },
      ],
    }));
    const ownSoldier = engine.units.find((u) => u.x === 2 && u.y === 2)!;
    const onEnemyVillage = engine.units.find((u) => u.x === 4 && u.y === 2)!;
    ownSoldier.hp = 50;
    onEnemyVillage.hp = 85;

    engine.endTurn(); // -> faction 1 turn: heals on the village tile
    expect(onEnemyVillage.hp).toBe(100);
    engine.endTurn(); // -> faction 0 turn: heals on own castle
    expect(ownSoldier.hp).toBe(70);
  });

  it('poison deals no health damage and expires after two ticks (original: -10/-10 stats only)', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [{ type: T.SOLDIER, faction: 0, x: 5, y: 5 }, { type: T.SOLDIER, faction: 1, x: 9, y: 9 }],
    }));
    const soldier = engine.units.find((u) => u.x === 5 && u.y === 5)!;
    soldier.poisonTurns = 2;
    soldier.hp = 100;
    engine.endTurn(); // -> faction 1 (nothing)
    engine.endTurn(); // -> faction 0: tick 1 — no hp loss
    expect(soldier.hp).toBe(100);
    expect(soldier.poisonTurns).toBe(1);
    engine.endTurn();
    engine.endTurn(); // tick 2
    expect(soldier.hp).toBe(100);
    expect(soldier.poisonTurns).toBe(0);
  });

  it('graves decay and vanish after graveTurns end-of-turns', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 1, y: 1 },
        { type: T.SOLDIER, faction: 1, x: 6, y: 5 },
      ],
    }), { graveTurns: 2 });
    const king = engine.units.find((u) => u.type === T.KING && u.faction === 0)!;
    const soldier = engine.units.find((u) => u.type === T.SOLDIER)!;
    soldier.hp = 10;
    engine.attack(king.id, soldier.id);
    expect(engine.graves).toHaveLength(1);
    expect(engine.status).toBe('running'); // faction 1 still has a king

    engine.endTurn();
    expect(engine.graves[0].turnsLeft).toBe(1);
    engine.endTurn();
    expect(engine.graves).toHaveLength(0);
  });

  it('holy aura: +10 attack, applied the moment the wisp finishes (wait), expires at the ally turn start', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.WISP, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 0, x: 5, y: 7 },   // distance 2: buffed
        { type: T.SOLDIER, faction: 0, x: 5, y: 8 },   // distance 3: not buffed
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
      ],
    }));
    const wisp = engine.units.find((u) => u.type === T.WISP)!;
    const near = engine.units.find((u) => u.x === 5 && u.y === 7)!;
    const far = engine.units.find((u) => u.x === 5 && u.y === 8)!;

    const waitResult = engine.waitUnit(wisp.id); // finishing the unit applies the aura immediately
    expect(waitResult.events.some((event) => event.type === 'holyBuffed')).toBe(true);
    expect(near.buffTurns).toBe(1);
    expect(near.attackBonus).toBe(10);
    expect(near.defenceBonus).toBe(0);
    expect(far.buffTurns).toBe(0);

    // wisp leaves the field; the existing buff ticks down and expires
    engine.units.splice(engine.units.indexOf(wisp), 1);
    engine.endTurn(); // f0 ends -> f1 turn
    expect(near.buffTurns).toBe(1);
    expect(near.attackBonus).toBe(10);
    engine.endTurn(); // f1 ends -> f0 turn start: buff 1->0, cleared
    expect(near.buffTurns).toBe(0);
    expect(near.attackBonus).toBe(0);
    expect(near.defenceBonus).toBe(0);
  });

  it('victory holds while the losing side still owns a castle', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[2, 2, castleOf(1)]],
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 6, y: 5 },
      ],
    }));
    const king0 = engine.units.find((u) => u.faction === 0)!;
    const king1 = engine.units.find((u) => u.faction === 1)!;
    king1.hp = 10;
    engine.attack(king0.id, king1.id);
    expect(engine.status).toBe('running'); // faction 1 still owns a castle
    expect(engine.kingDeaths[1]).toBe(1);
  });

  it('full victory flow: kill the last king with no castle left => team 1 wins', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 6, y: 5 },
      ],
    }));
    const king0 = engine.units.find((u) => u.faction === 0)!;
    const king1 = engine.units.find((u) => u.faction === 1)!;
    king1.hp = 10;
    const result = engine.attack(king0.id, king1.id);
    expect(engine.status).toBe('finished');
    expect(engine.winnerTeam).toBe(1);
    expect(result.events.some((event) => event.type === 'matchFinished')).toBe(true);
    expect(engine.endTurn().ok).toBe(false);
  });

  it('turn rotation skips players with no units and no castles; round increments on wrap', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 9, y: 9 },
      ],
    }));
    const king1 = engine.units.find((u) => u.faction === 1)!;
    engine.units.splice(engine.units.indexOf(king1), 1);
    expect(engine.isEliminated(1)).toBe(true);
    engine.endTurn();
    expect(engine.currentFaction).toBe(0);
    expect(engine.round).toBe(2);
  });

  it('a kingless player with units still gets turns but cannot win: match ends for the king owner (original rule)', () => {
    const engine = makeEngine(makeMap(11, 11, {
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 9 },
        { type: T.SOLDIER, faction: 1, x: 9, y: 8 },
      ],
    }));
    expect(engine.isAliveForVictory(0)).toBe(true);
    expect(engine.isAliveForVictory(1)).toBe(false);
    engine.endTurn();
    expect(engine.currentFaction).toBe(1); // still gets its turn...
    expect(engine.status).toBe('finished'); // ...but the match ends: single survivor team
    expect(engine.winnerTeam).toBe(1);
  });
});
