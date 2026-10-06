import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseJsonMap } from '../src/io/parsers';
import { GameEngine, UNIT_TYPE } from '../src/core/game';
import { loadTileset, loadUnitDataByType } from './fixtures';

/* Move Lab (s12): the movement regression map shipped with the game.
   The hero (king, moveRange 4) spawns at (7,7) between two mountain walls:
   a SINGLE column at x=6 (one mountain is crossable: 3+1=4 <= 4) and a DOUBLE
   column at x=8..9 (3+3=6 > 4, blocked). Water lane at y=9, forest y=10,
   hill y=11, road lane with an ally/enemy pair at y=2. */
const here = path.dirname(fileURLToPath(import.meta.url));
const assetsRoot = path.resolve(here, '../../../apps/web/public/assets');
const mapJson = readFileSync(path.join(assetsRoot, 'maps/skirmish/s12.json'), 'utf8');

function makeLabEngine(): GameEngine {
  const map = parseJsonMap('s12', mapJson)!;
  expect(map).not.toBeNull();
  return new GameEngine({
    map: { width: map.width, height: map.height, tiles: map.tiles, units: map.units },
    setup: {
      players: [
        { faction: 0, team: 1, nickname: 'blue' },
        { faction: 1, team: 2, nickname: 'red' },
      ],
      money: 1000,
      maxUnits: 20,
    },
    tileset: loadTileset(),
    unitDataByType: loadUnitDataByType(),
  });
}

describe('Move Lab (s12) movement rules', () => {
  it('map loads with the intended terrain lanes and remapped buildings', () => {
    const engine = makeLabEngine();
    expect(engine.tileAt(7, 2)).toBe(22);   // road lane
    expect(engine.tileAt(6, 7)).toBe(17);   // single mountain wall
    expect(engine.tileAt(8, 7)).toBe(17);   // double mountain wall
    expect(engine.tileAt(9, 7)).toBe(17);   // ...second tile of it
    expect(engine.tileAt(7, 6)).toBe(18);   // grass plain
    expect(engine.tileAt(7, 9)).toBe(0);    // water lane
    expect(engine.tileAt(7, 10)).toBe(15);  // forest lane
    expect(engine.tileAt(7, 11)).toBe(19);  // hill lane
    expect(engine.tileAt(2, 12)).toBe(101); // blue castle (remapped from raw 40)
    expect(engine.tileAt(12, 12)).toBe(103);// red castle (remapped from raw 42)
    expect(engine.tileAt(7, 12)).toBe(99);  // neutral castle (remapped from raw 38)
  });

  it('SINGLE mountain wall: one mountain can be crossed onto the grass behind it', () => {
    const engine = makeLabEngine();
    const hero = engine.unitAt(7, 7)!;
    expect(hero.type).toBe(UNIT_TYPE.KING);
    const { cost, reachable } = engine.computeReachable(hero.id);
    expect(cost[6][7]).toBe(3);              // step onto the mountain
    expect(reachable[6][7]).toBe(true);
    expect(cost[5][7]).toBe(4);              // ...and one grass tile behind it
    expect(reachable[5][7]).toBe(true);
    expect(engine.findPath(hero.id, 5, 7)).not.toBeNull();
  });

  it('DOUBLE mountain wall: the second mountain is out of reach (3+3 > 5)', () => {
    const engine = makeLabEngine();
    const hero = engine.unitAt(7, 7)!;
    const { cost, reachable } = engine.computeReachable(hero.id);
    expect(cost[8][7]).toBe(3);              // first mountain of the pair
    expect(reachable[8][7]).toBe(true);
    expect(reachable[9][7]).toBe(false);     // second mountain: never
    expect(Number.isFinite(cost[9][7])).toBe(false);
    expect(engine.findPath(hero.id, 9, 7)).toBeNull();
    expect(engine.findPath(hero.id, 10, 7)).toBeNull(); // anything behind the pair
  });

  it('water lane: one water tile is wadeable (1+3=4)', () => {
    const engine = makeLabEngine();
    const hero = engine.unitAt(7, 7)!;
    const { cost, reachable } = engine.computeReachable(hero.id);
    expect(cost[7][9]).toBe(4);              // grass + one water tile
    expect(reachable[7][9]).toBe(true);
    expect(engine.findPath(hero.id, 7, 9)).not.toBeNull();
  });

  it('forest behind the water stays out of range (1 + 3 + 2 = 6 > 5)', () => {
    const engine = makeLabEngine();
    const hero = engine.unitAt(7, 7)!;
    const { cost, reachable } = engine.computeReachable(hero.id);
    expect(cost[7][8]).toBe(1);              // grass step towards the water
    expect(reachable[7][10]).toBe(false);    // forest behind the water lane
  });

  it('road lane: ally pass-through with a disc, enemy blocks', () => {
    const engine = makeLabEngine();
    const hero = engine.unitAt(7, 7)!;
    hero.x = 7; hero.y = 2;                  // teleport onto the road lane
    const { cost, reachable } = engine.computeReachable(hero.id);
    expect(cost[3][2]).toBe(4);              // 4 tiles west along the road
    expect(cost[10][2]).toBe(3);             // east through the ally tile
    expect(reachable[9][2]).toBe(true);      // ally soldier stands there: disc + transit
    expect(engine.findPath(hero.id, 9, 2)).toBeNull();   // but cannot END on the ally
    expect(reachable[11][2]).toBe(false);    // enemy tile blocks
    expect(engine.findPath(hero.id, 12, 2)).toBeNull();
  });

  it('wyvern flies over the double wall and water (1 step per tile)', () => {
    const engine = makeLabEngine();
    const wyvern = engine.unitAt(7, 3)!;
    expect(wyvern.type).toBe(UNIT_TYPE.WYVERN);
    const { cost, reachable } = engine.computeReachable(wyvern.id);
    expect(cost[9][3]).toBe(2);              // straight over the double mountain wall
    expect(reachable[9][3]).toBe(true);
    expect(cost[11][3]).toBe(4);             // well past it
    expect(cost[7][9]).toBe(6);              // water 6 tiles away, still reachable (range 6)
    expect(reachable[7][9]).toBe(true);
  });

  it('crystall: water costs 3 (no discount), mountains are impassable', () => {
    const engine = makeLabEngine();
    const crystall = engine.unitAt(12, 8)!;
    expect(crystall.type).toBe(UNIT_TYPE.CRYSTALL);
    const { cost, reachable } = engine.computeReachable(crystall.id);
    expect(cost[12][9]).toBe(3);             // water costs crystall the full 3 steps
    expect(reachable[12][9]).toBe(true);     // 3 <= range 6
    expect(reachable[11][9]).toBe(true);     // one water tile from the side: 1 grass + 3 water = 4
    expect(cost[11][9]).toBe(4);
    expect(reachable[10][9]).toBe(true);     // via the grass row above the lane: 1 + 1 + 3 = 5 <= 6
    expect(reachable[9][9]).toBe(false);     // third water tile in the lane: 1 + 1 + 3 + 3 = 8 > 6
    // move it between the mountain walls: mountains are impassable for crystall
    crystall.x = 7; crystall.y = 4;
    const walls = engine.computeReachable(crystall.id);
    expect(walls.reachable[6][4]).toBe(false); // single wall blocks it
    expect(Number.isFinite(walls.cost[8][4])).toBe(false);
  });
});
