// Generates the movement test map "Move Lab" (s12) in the JSON export format:
// tiles are column-major with ORIGINAL AE2 ids (parseJsonMap remaps on load).
const fs = require('fs');

const W = 15;
const H = 15;
const SNOW = 17, FOREST = 15, HILL = 18, MOUNTAIN = 19, ROAD = 22, ROAD_V = 21, WATER = 0, BRIDGE_V = 29;

// runtime row-major ids (normalized building ids)
const rows = [];
for (let y = 0; y < H; y += 1) rows.push(new Array(W).fill(SNOW));
const wall = (y) => { rows[y].fill(MOUNTAIN); };
wall(0);
wall(H - 1);
for (let y = 1; y < H - 1; y += 1) {
  rows[y][0] = MOUNTAIN;
  rows[y][W - 1] = MOUNTAIN;
}
for (let x = 1; x < W - 1; x += 1) rows[2][x] = ROAD;          // hero lane
for (let x = 1; x < W - 1; x += 1) rows[5][x] = FOREST;        // forest lane
for (let x = 1; x < W - 1; x += 1) rows[6][x] = HILL;          // hill lane
for (let x = 1; x < W - 1; x += 1) rows[7][x] = WATER;         // water lane
rows[7][7] = BRIDGE_V;                                          // bridge across
for (let x = 1; x < W - 1; x += 1) rows[9][x] = MOUNTAIN;      // mountain wall
rows[9][7] = SNOW;                                              // ...with one pass
rows[12][2] = 101;                                              // blue castle
rows[12][12] = 103;                                             // red castle
rows[12][7] = 99;                                               // neutral castle
rows[10][5] = 36;                                               // neutral village

// runtime -> original AE2 id (inverse of remapTile)
const toRaw = (t) => (t === 99 ? 38 : t >= 100 && t <= 107 ? t - 100 + 39 : t);

// column-major export
const tiles = [];
for (let x = 0; x < W; x += 1) {
  for (let y = 0; y < H; y += 1) tiles.push(toRaw(rows[y][x]));
}

// units in export format: factions are 0-based (parser adds +1)
const units = [
  { type: 9, faction: 0, x: 7, y: 2 },    // blue hero on the road lane
  { type: 0, faction: 0, x: 9, y: 2 },    // blue soldier: ally pass-through
  { type: 0, faction: 1, x: 11, y: 2 },   // red soldier: enemy blocks the road
  { type: 8, faction: 0, x: 7, y: 8 },    // blue wyvern: flies over everything
  { type: 11, faction: 1, x: 3, y: 8 },   // red crystall: water 1, mountains blocked
  { type: 9, faction: 1, x: 12, y: 12 },  // red hero at his castle
];

const out = { name: 'Move Lab', width: W, height: H, tiles, units };
const dir = __dirname + '/../public/assets/maps/skirmish';
fs.writeFileSync(dir + '/s12.json', JSON.stringify(out));
console.log('s12.json written,', tiles.length, 'tiles');
