import { getBuildingOwner } from '@trs/shared';
import { ABILITY, type EngineUnit, type GameEngine } from '../core/game';
import type { Rng } from '../core/rng';

export interface AiIntent {
  kind: 'move' | 'attack' | 'siege' | 'capture' | 'buy' | 'wait' | 'raiseSkeleton';
  unitId?: number;
  x?: number;
  y?: number;
  targetId?: number;
  type?: number;
}

export type AiStep = AiIntent[];

/** J2ME AI type priority (MD.java var_36cf): soldier 0, wisp 1, archer 2, rest 3. */
const TYPE_PRIORITY = [0, 2, 3, 3, 1, 3, 3, 3, 3, 3, 3, 3];
const KING = 9;
const SOLDIER = 0;
const ARCHER = 1;

interface Goal {
  x: number;
  y: number;
  weight: number;
}

const manhattan = (ax: number, ay: number, bx: number, by: number) => Math.abs(ax - bx) + Math.abs(ay - by);

function effectivePower(engine: GameEngine, unit: EngineUnit): number {
  const data = engine.getUnitData(unit.type);
  if (!data) return 0;
  const levelBonus = (unit.level - 1) * 2;
  return ((data.attackMin + data.attackMax + data.defence + unit.attackBonus + unit.defenceBonus + levelBonus) * unit.hp) / 100;
}

function estimateDamage(engine: GameEngine, attacker: EngineUnit, ax: number, ay: number, target: EngineUnit): number {
  const data = engine.getUnitData(attacker.type);
  const targetData = engine.getUnitData(target.type);
  if (!data || !targetData) return 0;
  const tile = engine.tiles[target.y * engine.width + target.x];
  const atk = Math.floor((data.attackMin + data.attackMax) / 2) + attacker.attackBonus + (attacker.level - 1) * 2;
  const def = targetData.defence + target.defenceBonus + (target.level - 1) * 2 + engine.getTerrainDefence(tile);
  return Math.max(0, Math.floor(((atk - def) * attacker.hp) / 100));
}

function collectGoals(engine: GameEngine, faction: number): Goal[] {
  const goals: Goal[] = [];
  for (let y = 0; y < engine.height; y += 1) {
    for (let x = 0; x < engine.width; x += 1) {
      const tile = engine.tiles[y * engine.width + x];
      const type = engine.getTileType(tile);
      // Original AI scoring: enemy castle +300, enemy village (type 8) +200.
      if (type === 9 && getBuildingOwner(tile) !== faction + 1) goals.push({ x, y, weight: 300 });
      else if (type === 8 && getBuildingOwner(tile) !== faction + 1) goals.push({ x, y, weight: 200 });
    }
  }
  for (const unit of engine.units) {
    if (unit.faction !== faction && unit.type === KING) goals.push({ x: unit.x, y: unit.y, weight: 150 });
  }
  return goals;
}

/**
 * AI pathing guard: never park a unit on a building it cannot occupy. A
 * soldier sitting on an enemy castle blocks the king that could take it and
 * can deadlock the match, since the castle keeps its owner (and its income)
 * until a king captures it.
 */
function canOccupyTile(engine: GameEngine, unit: EngineUnit, x: number, y: number): boolean {
  const tile = engine.tiles[y * engine.width + x];
  const type = engine.getTileType(tile);
  if (type !== 8 && type !== 9) return true;
  if (getBuildingOwner(tile) === unit.faction + 1) return true;
  if (type === 9) return engine.hasAbility(unit.type, ABILITY.KING);
  return engine.hasAbility(unit.type, ABILITY.CAPTURE_VILLAGE);
}

function scorePosition(engine: GameEngine, unit: EngineUnit, x: number, y: number, goals: Goal[]): number {
  let score = 0;
  let bestGoal = 0;
  for (const goal of goals) {
    const dist = manhattan(goal.x, goal.y, x, y);
    const value = goal.weight - dist * 12;
    if (value > bestGoal) bestGoal = value;
  }
  score += bestGoal;
  const tile = engine.tiles[y * engine.width + x];
  const type = engine.getTileType(tile);
  score += engine.getTerrainDefence(tile) * 2;
  if (unit.hp < 50 && (type === 8 || type === 9) && getBuildingOwner(tile) === unit.faction + 1) {
    score += 100 - unit.hp;
  }
  return score;
}

function scoreAttack(engine: GameEngine, attacker: EngineUnit, ax: number, ay: number, target: EngineUnit): number {
  const atk = effectivePower(engine, attacker);
  const def = effectivePower(engine, target);
  const dist = manhattan(ax, ay, target.x, target.y);
  const targetData = engine.getUnitData(target.type);
  const canCounter = dist === 1 && (targetData?.minAttackRange ?? 1) === 1;
  let score = canCounter ? atk * 1.5 - def * 0.5 : atk * 2;
  if (target.type === KING) score += 25;
  if (target.type === 11) score += 100; // crystals are a priority target (MD.java:7560)
  const damage = estimateDamage(engine, attacker, ax, ay, target);
  score += damage >= target.hp ? 60 : damage * 0.5;
  return score;
}

function decidePurchase(engine: GameEngine, faction: number, rng: Rng): { type: number } | null {
  const gold = engine.gold[faction];
  const counts: Record<number, number> = {};
  for (const unit of engine.units) {
    if (unit.faction !== faction) continue;
    if (unit.type === 10 || unit.type === 11) continue;
    counts[unit.type] = (counts[unit.type] ?? 0) + 1;
  }

  const kingAlive = engine.units.some((unit) => unit.faction === faction && unit.type === KING);
  if (!kingAlive) {
    const cost = engine.getUnitCost(KING, faction);
    if (cost < 1000) {
      // Original priority: revive the dead king first — save for it instead
      // of frittering gold on lesser units.
      return gold >= cost ? { type: KING } : null;
    }
  }

  if ((counts[SOLDIER] ?? 0) < 2 && gold >= 150) return { type: SOLDIER };
  if ((counts[ARCHER] ?? 0) < 2 && gold >= 250) return { type: ARCHER };

  const unitCount = engine.countUnits(faction);
  const ownPower = engine.units.filter((u) => u.faction === faction).reduce((sum, u) => sum + effectivePower(engine, u), 0);
  let enemyPower = 0;
  for (const player of engine.players) {
    if (player.faction === faction) continue;
    const power = engine.units.filter((u) => u.faction === player.faction).reduce((sum, u) => sum + effectivePower(engine, u), 0);
    enemyPower = Math.max(enemyPower, power);
  }

  if (gold >= 1000 || unitCount < 8 || ownPower < enemyPower) {
    const buyable: number[] = [];
    for (let type = 0; type <= 8; type += 1) {
      const data = engine.getUnitData(type);
      if (!data || data.cost <= 0) continue;
      if ((counts[type] ?? 0) >= 1 && data.cost < 600) continue;
      if (gold >= data.cost) buyable.push(type);
    }
    if (buyable.length > 0) return { type: buyable[rng.int(buyable.length)] };
  }
  return null;
}

function findOwnCastles(engine: GameEngine, faction: number): Array<{ x: number; y: number }> {
  const castles: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < engine.height; y += 1) {
    for (let x = 0; x < engine.width; x += 1) {
      const tile = engine.tiles[y * engine.width + x];
      if (engine.getTileType(tile) === 9 && getBuildingOwner(tile) === faction + 1) castles.push({ x, y });
    }
  }
  return castles;
}

function pickPurchaseCastle(engine: GameEngine, faction: number, castles: Array<{ x: number; y: number }>): { x: number; y: number } {
  // Castle nearest to an enemy king (or any enemy castle), like MD.java:6959+.
  let anchor: { x: number; y: number } | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const unit of engine.units) {
    if (unit.faction === faction || unit.type !== KING) continue;
    for (const castle of castles) {
      const dist = manhattan(castle.x, castle.y, unit.x, unit.y);
      if (dist < bestDist) {
        bestDist = dist;
        anchor = castle;
      }
    }
  }
  if (anchor) return anchor;
  return castles[0];
}

/** Try the original 'occupy' action and return the matching intent. */
function planCapture(engine: GameEngine, unit: EngineUnit): AiIntent | null {
  const result = engine.capture(unit.id);
  return result.ok ? { kind: 'capture', unitId: unit.id } : null;
}

/** Catapult: raze the first enemy village in range (only before moving). */
function planSiege(engine: GameEngine, unit: EngineUnit): AiIntent | null {
  const targets = engine.getSiegeTargets(unit.id);
  for (const target of targets) {
    const result = engine.siege(unit.id, target.x, target.y);
    if (result.ok) return { kind: 'siege', unitId: unit.id, x: target.x, y: target.y };
  }
  return null;
}

function planUnitAction(engine: GameEngine, unit: EngineUnit, faction: number): AiIntent[] | null {
  // Crystals never fight: just hold position.
  if (unit.type === 11) {
    engine.waitUnit(unit.id);
    return [{ kind: 'wait', unitId: unit.id }];
  }

  // Wizard (bit 5) raises skeletons from adjacent graves first (MD.java:3726).
  if (engine.hasAbility(unit.type, ABILITY.RAISE)) {
    const grave = engine.graves.find((candidate) => manhattan(candidate.x, candidate.y, unit.x, unit.y) === 1 && !engine.unitAt(candidate.x, candidate.y));
    if (grave) {
      const result = engine.raiseSkeleton(unit.id);
      if (result.ok) return [{ kind: 'raiseSkeleton', unitId: unit.id }];
    }
  }

  // Original 'occupy': capture takes priority over fighting — it is the whole
  // point of soldiers (villages) and kings (castles).
  const captureNow = planCapture(engine, unit);
  if (captureNow) return [captureNow];

  // Catapults are siege engines: raze an enemy village instead of idling.
  const siegeNow = planSiege(engine, unit);
  if (siegeNow) return [siegeNow];

  const immobileFire = engine.hasAbility(unit.type, ABILITY.STATIONARY);
  const goals = collectGoals(engine, faction);
  const reach = engine.computeReachable(unit.id);

  const candidates: Array<{ x: number; y: number }> = [{ x: unit.x, y: unit.y }];
  for (let x = 0; x < engine.width; x += 1) {
    for (let y = 0; y < engine.height; y += 1) {
      if (reach.reachable[x]?.[y] && !engine.unitAt(x, y, unit.id) && canOccupyTile(engine, unit, x, y)) candidates.push({ x, y });
    }
  }

  let bestScore = Number.NEGATIVE_INFINITY;
  let bestMove: { x: number; y: number } | null = null;
  let bestAttack: number | null = null;

  for (const pos of candidates) {
    const isCurrent = pos.x === unit.x && pos.y === unit.y;
    const posScore = scorePosition(engine, unit, pos.x, pos.y, goals);
    const attacksAllowed = isCurrent || !immobileFire;

    let attackScore = 0;
    let attackTarget: number | null = null;
    if (attacksAllowed) {
      const targets = isCurrent ? engine.getAttackTargets(unit.id) : engine.getAttackTargets(unit.id, pos.x, pos.y);
      for (const target of targets) {
        const score = scoreAttack(engine, unit, pos.x, pos.y, target);
        if (score > attackScore) {
          attackScore = score;
          attackTarget = target.id;
        }
      }
    }

    const total = posScore + attackScore;
    if (total > bestScore) {
      bestScore = total;
      bestMove = isCurrent ? null : pos;
      bestAttack = attackTarget;
    }
  }

  const intents: AiIntent[] = [];
  if (bestMove) {
    const result = engine.moveUnit(unit.id, bestMove.x, bestMove.y);
    if (result.ok) intents.push({ kind: 'move', unitId: unit.id, x: bestMove.x, y: bestMove.y });
    else bestAttack = null;
  }

  // Moved onto a capturable building: occupy instead of attacking.
  if (intents.length > 0) {
    const captureAfterMove = planCapture(engine, unit);
    if (captureAfterMove) return [...intents, captureAfterMove];
  }

  if (bestAttack !== null) {
    const result = engine.attack(unit.id, bestAttack);
    if (result.ok) {
      intents.push({ kind: 'attack', unitId: unit.id, targetId: bestAttack });
      return intents;
    }
  }

  const wait = engine.waitUnit(unit.id);
  if (!wait.ok && intents.length === 0) return null;
  return [...intents, { kind: 'wait', unitId: unit.id }];
}

/**
 * Plan a complete AI turn for `faction` against the live engine state.
 * Planning runs on an internal clone; the returned steps are meant to be
 * replayed against the live engine (all intents re-validate there).
 */
export function planAiTurn(realEngine: GameEngine, faction: number, rng: Rng): AiStep[] {
  const engine = realEngine.clone();
  const steps: AiStep[] = [];

  // ---- purchases at the start of the turn (MD.java:6959-7091)
  const castles = findOwnCastles(engine, faction);
  if (castles.length > 0) {
    let guard = 6;
    while (guard > 0) {
      guard -= 1;
      const decision = decidePurchase(engine, faction, rng);
      if (!decision) break;
      const castle = pickPurchaseCastle(engine, faction, castles);
      const result = engine.buyUnit(decision.type, castle.x, castle.y);
      if (!result.ok) break;
      steps.push([{ kind: 'buy', type: decision.type, x: castle.x, y: castle.y }]);
    }
  }

  // ---- unit actions in J2ME priority order (type, then lower hp first)
  const order = engine.units
    .filter((unit) => unit.faction === faction && unit.type !== 11)
    .sort((a, b) => TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type] || a.hp - b.hp);

  for (const snapshot of order) {
    const unit = engine.units.find((candidate) => candidate.id === snapshot.id);
    if (!unit || unit.finished || unit.faction !== faction) continue;
    const step = planUnitAction(engine, unit, faction);
    if (step && step.length > 0) steps.push(step);
  }

  return steps;
}

/**
 * Plan exactly ONE unit action (next by J2ME priority) — used by the server
 * per-unit turn timer to auto-finish units one at a time.
 */
export function planSingleUnitStep(realEngine: GameEngine, faction: number, rng: Rng): AiStep | null {
  const engine = realEngine.clone();
  const order = engine.units
    .filter((unit) => unit.faction === faction && !unit.finished && unit.type !== 11)
    .sort((a, b) => TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type] || a.hp - b.hp);
  const unit = order[0];
  if (!unit) return null;
  const step = planUnitAction(engine, unit, faction);
  return step && step.length > 0 ? step : null;
}
