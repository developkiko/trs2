// Generates the movement test map "Move Lab" (s12) in the JSON export format:
// tiles are column-major with ORIGINAL AE2 ids (parseJsonMap remaps on load).
//
// Layout (row-major, 15x15): the hero (king, moveRange 5) spawns at (7,7)
// between two mountain walls - a SINGLE mountain column at x=6 (crossable:
// 3+1=4 <= 5) and a DOUBLE column at x=8..9 (blocked for ground: 3+3=6 > 5).
// A wadeable water lane sits at y=9 (3+1=4), forest at y=10 (2/tile), hill at
// y=11 (2/tile), the road lane with an ally/enemy blocker pair at y=2. The
// wyvern (flies) and crystall (water 3, mountains impassable) spawn nearby.
const fs = require('fs');

const W = 15;
const H = 15;
// Original 2.5 tiles0.prop ids: 0 water, 15 forest, 17 mountain, 18 grass,
// 19 hill, 22 road.
const GRASS = 18, FOREST = 15, HILL = 19, MOUNTAIN = 17, ROAD = 22, WATER = 0;

const rows = [];
for (let y = 0; y < H; y += 1) rows.push(new Array(W).fill(GRASS));

// outer mountain border
for (let x = 0; x < W; x += 1) { rows[0][x] = MOUNTAIN; rows[H - 1][x] = MOUNTAIN; }
for (let y = 0; y < H; y += 1) { rows[y][0] = MOUNTAIN; rows[y][W - 1] = MOUNTAIN; }

// road lane with the ally/enemy pair
for (let x = 1; x < W - 1; x += 1) rows[2][x] = ROAD;

// mountain test walls around the hero spawn (hero at 7,7, range 5):
// x=6 single wall (one mountain CAN be crossed: 3 + 1 = 4 <= 5)
// x=8..9 double wall (two mountains CANNOT: 3 + 3 = 6 > 5)
for (let y = 4; y <= 8; y += 1) rows[y][6] = MOUNTAIN;
for (let y = 4; y <= 8; y += 1) { rows[y][8] = MOUNTAIN; rows[y][9] = MOUNTAIN; }

// wadeable water lane (cost 3 per tile - one tile is crossable, two are not)
for (let x = 1; x < W - 1; x += 1) rows[9][x] = WATER;

// forest / hill lanes
for (let x = 1; x < W - 1; x += 1) rows[10][x] = FOREST;
for (let x = 1; x < W - 1; x += 1) rows[11][x] = HILL;

// castles + village
rows[12][2] = 101;   // blue castle
rows[12][7] = 99;    // neutral castle
rows[12][12] = 103;  // red castle
rows[13][5] = 36;    // neutral ruin (village-type: soldier-capturable)

// runtime -> original AE2 id (inverse of remapTile)
const toRaw = (t) => (t === 99 ? 38 : t >= 100 && t <= 107 ? t - 100 + 39 : t);

// column-major export
const tiles = [];
for (let x = 0; x < W; x += 1) {
  for (let y = 0; y < H; y += 1) tiles.push(toRaw(rows[y][x]));
}

// units in export format: factions are 0-based (parser adds +1)
const units = [
  { type: 9, faction: 0, x: 7, y: 7 },    // blue hero between the walls
  { type: 0, faction: 0, x: 9, y: 2 },    // blue soldier: ally pass-through on the road
  { type: 0, faction: 1, x: 11, y: 2 },   // red soldier: enemy blocks the road
  { type: 8, faction: 0, x: 7, y: 3 },    // blue wyvern: flies over everything
  { type: 11, faction: 1, x: 12, y: 8 },  // red crystall: water 3, mountains blocked
  { type: 9, faction: 1, x: 12, y: 12 },  // red hero at his castle
];

const out = { name: 'Move Lab', width: W, height: H, tiles, units };
const dir = __dirname + '/../public/assets/maps/skirmish';
fs.writeFileSync(dir + '/s12.json', JSON.stringify(out));
console.log('s12.json written,', tiles.length, 'tiles');
