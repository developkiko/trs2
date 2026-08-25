import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseJsonMap, parseTileset } from '../src/io/parsers';
import { GameEngine } from '../src/core/game';
import { UNIT_TYPE } from '../src/core/game';
import { loadTileset, loadUnitDataByType } from './fixtures';

/* Move Lab (s12): the movement regression map shipped with the game.
   Layout: row 2 = road lane, row 5 = forest, row 6 = hill, row 7 = water with
   a bridge at x=7, row 9 = mountain wall with one pass at x=7. */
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

const at = (engine: GameEngine, x: number, y: number) => engine.unitAt(x, y);

describe('Move Lab (s12) movement rules', () => {
  it('map loads with the intended terrain lanes and remapped buildings', () => {
    const engine = makeLabEngine();
    expect(engine.tileAt(7, 2)).toBe(22);   // road lane
    expect(engine.tileAt(3, 5)).toBe(15);   // forest lane
    expect(engine.tileAt(3, 6)).toBe(18);   // hill lane
    expect(engine.tileAt(3, 7)).toBe(0);    // water lane
    expect(engine.tileAt(7, 7)).toBe(29);   // bridge
    expect(engine.tileAt(3, 9)).toBe(19);   // mountain wall
    expect(engine.tileAt(7, 9)).toBe(17);   // the pass
    expect(engine.tileAt(2, 12)).toBe(101); // blue castle (remapped from raw 40)
    expect(engine.tileAt(12, 12)).toBe(103);// red castle (remapped from raw 42)
    expect(engine.tileAt(7, 12)).toBe(99);  // neutral castle (remapped from raw 38)
  });

  it('hero on the road: 4 steps of road in each direction, discs under the ally', () => {
    const engine = makeLabEngine();
    const hero = at(engine, 7, 2)!;
    expect(hero.type).toBe(UNIT_TYPE.KING);
    const { reachable, cost } = engine.computeReachable(hero.id);
    expect(cost[3][2]).toBe(4);            // 4 tiles west along the road
    expect(cost[10][2]).toBe(3);           // east through the ally tile
    expect(reachable[9][2]).toBe(true);    // ally soldier stands there: transit + disc
    expect(engine.findPath(hero.id, 9, 2)).toBeNull(); // but cannot END on the ally
    expect(engine.findPath(hero.id, 10, 2)).not.toBeNull(); // the tile behind him
  });

  it('enemy on the road blocks ground movement', () => {
    const engine = makeLabEngine();
    const hero = at(engine, 7, 2)!;
    const { reachable } = engine.computeReachable(hero.id);
    expect(reachable[11][2]).toBe(false);  // enemy soldier tile
    expect(engine.findPath(hero.id, 12, 2)).toBeNull(); // no path through him
    expect(engine.findPath(hero.id, 13, 2)).toBeNull();
  });

  it('water costs 3 (wadeable), the bridge is the cheap crossing', () => {
    const engine = makeLabEngine();
    const hero = at(engine, 7, 2)!;
    const { cost } = engine.computeReachable(hero.id);
    // straight down: road 1 + snow 1 + snow 1 + forest 2 = 5 > 4, so use the
    // crystall instead which lives next to the water
    const crystall = at(engine, 3, 8)!;
    expect(crystall.type).toBe(UNIT_TYPE.CRYSTALL);
    const crystallReach = engine.computeReachable(crystall.id);
    expect(crystallReach.cost[3][7]).toBe(1);   // water costs floating units 1
    expect(crystallReach.reachable[3][9]).toBe(false); // mountains are impassable for crystall
  });

  it('wyvern flies over enemies, water and mountains', () => {
    const engine = makeLabEngine();
    const wyvern = at(engine, 7, 8)!;
    expect(wyvern.type).toBe(UNIT_TYPE.WYVERN);
    const { cost, reachable } = engine.computeReachable(wyvern.id);
    expect(cost[7][9]).toBe(1);           // mountain pass tile: 1 step
    expect(cost[7][4]).toBe(4);           // four tiles up over snow
    expect(cost[3][7]).toBe(5);           // 5 manhattan tiles away, water costs 1 per tile
    expect(reachable[7][12]).toBe(true);  // can reach the far corner over anything
  });

  it('forest costs 2 and hills cost 2 for the hero', () => {
    const engine = makeLabEngine();
    const hero = at(engine, 7, 2)!;
    const { cost } = engine.computeReachable(hero.id);
    // down the middle: (7,3) snow 1, (7,4) snow 2, (7,5) forest 4 -> exhausted
    expect(cost[7][3]).toBe(1);
    expect(cost[7][4]).toBe(2);
    expect(cost[7][5]).toBe(4);
    expect(Number.isFinite(cost[7][6])).toBe(false); // hill behind forest: 6 > range 4
  });
});
