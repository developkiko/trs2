import { describe, expect, it } from 'vitest';
import { GameEngine, planAiTurn, Rng, type AiStep } from '../src';
import { makeEngine, makeMap, T, castleOf, villageOf } from './fixtures';

function applySteps(engine: GameEngine, steps: AiStep[]): void {
  for (const step of steps) {
    for (const intent of step) {
      switch (intent.kind) {
        case 'buy':
          engine.buyUnit(intent.type!, intent.x!, intent.y!);
          break;
        case 'move':
          engine.moveUnit(intent.unitId!, intent.x!, intent.y!);
          break;
        case 'attack':
          engine.attack(intent.unitId!, intent.targetId!);
          break;
        case 'wait':
          engine.waitUnit(intent.unitId!);
          break;
        case 'raiseSkeleton':
          engine.raiseSkeleton(intent.unitId!);
          break;
        case 'siege':
          engine.siege(intent.unitId!, intent.x!, intent.y!);
          break;
        case 'capture':
          engine.capture(intent.unitId!);
          break;
        default:
          break;
      }
    }
  }
}

describe('AI', () => {
  it('buys units at turn start when gold allows', () => {
    const engine = makeEngine(makeMap(13, 13, {
      tiles: [
        [2, 2, castleOf(0)],
        [10, 10, castleOf(1)],
      ],
      units: [
        { type: T.KING, faction: 0, x: 2, y: 2 },
        { type: T.KING, faction: 1, x: 10, y: 10 },
      ],
    }), { money: 1000 });
    const steps = planAiTurn(engine, 0, new Rng(7));
    const buys = steps.filter((step) => step[0]?.kind === 'buy');
    expect(buys.length).toBeGreaterThanOrEqual(1);
    expect(engine.gold[0]).toBe(1000); // planning must not mutate the live engine

    applySteps(engine, steps);
    expect(engine.gold[0]).toBeLessThan(1000);
    expect(engine.countUnits(0)).toBeGreaterThan(1);
  });

  it('finishes every unit it owns', () => {
    const engine = makeEngine(makeMap(13, 13, {
      tiles: [
        [2, 2, castleOf(0)],
        [10, 10, castleOf(1)],
      ],
      units: [
        { type: T.KING, faction: 0, x: 2, y: 2 },
        { type: T.SOLDIER, faction: 0, x: 3, y: 2 },
        { type: T.SOLDIER, faction: 0, x: 2, y: 3 },
        { type: T.KING, faction: 1, x: 10, y: 10 },
      ],
    }), { money: 600 });
    const steps = planAiTurn(engine, 0, new Rng(11));
    applySteps(engine, steps);
    const unfinished = engine.units.filter((unit) => unit.faction === 0 && !unit.finished);
    expect(unfinished).toHaveLength(0);
  });

  it('catapult never combines move + attack in one turn', () => {
    const engine = makeEngine(makeMap(15, 15, {
      tiles: [[7, 7, castleOf(0)], [7, 10, castleOf(1)]],
      units: [
        { type: T.CATAPULT, faction: 0, x: 6, y: 7 },
        { type: T.KING, faction: 0, x: 7, y: 6 },
        { type: T.SOLDIER, faction: 1, x: 7, y: 10 },
        { type: T.KING, faction: 1, x: 6, y: 10 },
      ],
    }), { money: 0 });
    const steps = planAiTurn(engine, 0, new Rng(3));
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      const moved = step.some((intent) => intent.kind === 'move');
      const attacked = step.some((intent) => intent.kind === 'attack' || intent.kind === 'siege');
      const isCatapult = step.some((intent) => engine.getUnit(intent.unitId ?? -1)?.type === T.CATAPULT);
      if (isCatapult) expect(moved && attacked).toBe(false);
    }
  });

  it('AI vs AI battle runs to completion deterministically', () => {
    const buildEngine = () => makeEngine(makeMap(9, 9, {
      tiles: [
        [2, 2, castleOf(0)],
        [6, 6, castleOf(1)],
      ],
      units: [
        { type: T.KING, faction: 0, x: 2, y: 2 },
        { type: T.KING, faction: 1, x: 6, y: 6 },
      ],
    }), { money: 300, maxUnits: 20 });

    const engine = buildEngine();
    const rng = new Rng(42);
    let rounds = 0;
    while (engine.status === 'running' && rounds < 200) {
      const steps = planAiTurn(engine, engine.currentFaction, rng);
      applySteps(engine, steps);
      // the match may finish mid-turn (last king killed): endTurn then reports failure
      const ended = engine.endTurn();
      expect(ended.ok || engine.status === 'finished').toBe(true);
      rounds += 1;
    }
    expect(engine.status).toBe('finished');
    expect(rounds).toBeGreaterThan(2);
    expect(rounds).toBeLessThan(200);

    // determinism: same seed produces the same match
    const engine2 = buildEngine();
    const rng2 = new Rng(42);
    let rounds2 = 0;
    while (engine2.status === 'running' && rounds2 < 200) {
      const steps = planAiTurn(engine2, engine2.currentFaction, rng2);
      applySteps(engine2, steps);
      engine2.endTurn();
      rounds2 += 1;
    }
    expect(rounds2).toBe(rounds);
    expect(engine2.winnerTeam).toBe(engine.winnerTeam);
  });

  it('clone() produces an independent engine', () => {
    const engine = makeEngine(makeMap(11, 11, {
      tiles: [[5, 5, castleOf(0)]],
      units: [
        { type: T.KING, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 1, y: 1 },
      ],
    }));
    const clone = engine.clone();
    expect(clone).not.toBe(engine);
    expect(clone.units.map((unit) => unit.id)).toEqual(engine.units.map((unit) => unit.id));
    clone.units[0].hp = 1;
    expect(engine.units[0].hp).toBe(100);
  });

  it('occupies an enemy village with a soldier (explicit OCCUPY intent)', () => {
    const engine = makeEngine(makeMap(9, 9, {
      tiles: [[4, 4, villageOf(1)]],
      units: [
        { type: T.SOLDIER, faction: 0, x: 4, y: 4 },
        { type: T.KING, faction: 1, x: 8, y: 8 },
      ],
    }), { money: 0 });
    const steps = planAiTurn(engine, 0, new Rng(7));
    expect(steps.flat().some((intent) => intent.kind === 'capture')).toBe(true);
    applySteps(engine, steps);
    expect(engine.tiles[4 * 9 + 4]).toBe(villageOf(0));
  });

  it('sieges an enemy village with a catapult instead of idling', () => {
    const engine = makeEngine(makeMap(13, 13, {
      tiles: [[8, 5, villageOf(1)]],
      units: [
        { type: T.CATAPULT, faction: 0, x: 5, y: 5 },
        { type: T.KING, faction: 1, x: 1, y: 1 },
      ],
    }), { money: 0 });
    const steps = planAiTurn(engine, 0, new Rng(7));
    expect(steps.flat().some((intent) => intent.kind === 'siege')).toBe(true);
    applySteps(engine, steps);
    expect(engine.tiles[5 * 13 + 8]).toBe(36);
  });
});
