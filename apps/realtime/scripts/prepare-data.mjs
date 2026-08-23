// Bundles game data (official maps, unit stats, tileset) from the web app's
// assets into a single JSON import for the Cloudflare Worker.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const assetsRoot = path.resolve(here, '../../web/public/assets');
const outDir = path.resolve(here, '../data');
mkdirSync(outDir, { recursive: true });

// Minimal re-implementations of the engine parsers (node has no workspace TS imports here).
function cleanLines(text) {
  return text.split(/\r?\n/).map((line) => line.replace(/;.*/, '').trim()).filter(Boolean);
}

function parseUnit(text) {
  const data = { moveRange: 0, attackMin: 0, attackMax: 0, defence: 0, maxAttackRange: 0, minAttackRange: 0, cost: 0, characterPositions: [], properties: [], abilities: [] };
  for (const line of cleanLines(text)) {
    const parts = line.split(/\s+/);
    const command = parts[0].toLowerCase();
    if (command === 'moverange') data.moveRange = Number(parts[1]);
    if (command === 'attack') { data.attackMin = Number(parts[1]); data.attackMax = Number(parts[2]); }
    if (command === 'defence') data.defence = Number(parts[1]);
    if (command === 'attackrange') { data.maxAttackRange = Number(parts[1]); data.minAttackRange = Number(parts[2]); }
    if (command === 'cost') data.cost = Number(parts[1]);
    if (command === 'charpos') data.characterPositions[Number(parts[1])] = { x: Number(parts[2]), y: Number(parts[3]) };
    if (command === 'hasproperty') { data.properties.push(Number(parts[1])); data.abilities.push(Number(parts[1])); }
  }
  data.characterPositions = data.characterPositions.filter(Boolean);
  return data;
}

function parseTileset(text) {
  const types = [];
  const tiles = [];
  for (const line of cleanLines(text)) {
    const parts = line.split(/\s+/);
    if (parts[0].toLowerCase() === 'typedef') {
      types[Number(parts[1])] = { id: Number(parts[1]), stepsRequired: Number(parts[2]), defenceBonus: Number(parts[3]), background: parts[4], foreground: parts[5] };
    }
    if (parts[0].toLowerCase() === 'tiledef') {
      tiles[Number(parts[1])] = { id: Number(parts[1]), terrainType: Number(parts[2]), smallTile: Number(parts[3]) };
    }
  }
  return { types: types.filter(Boolean), tiles: tiles.filter(Boolean) };
}

const UNIT_NAMES = ['soldier', 'archer', 'lizard', 'wizard', 'wisp', 'spider', 'golem', 'catapult', 'wyvern', 'king', 'skeleton', 'crystall'];
const OLD_TO_NEW_TILE = { 37: 37, 38: 99, 39: 100, 40: 101, 41: 102, 42: 103, 43: 104, 44: 105, 45: 106, 46: 107 };
const SKIRMISH_NAMES = ['Icy Paths', 'The Crossing', 'Frozen Fields', 'Crossroads', 'Solitude', 'Peak Island', 'Waterways', 'Liberty Port', 'Winterstorm', 'Morningstar', 'The Crucible', 'Shadowlands'];
const CAMPAIGN_NAMES = ['Borderlands', 'Hammerfall', 'Onslaught', 'Aerie', 'Rift', 'Crossing', 'Under Siege', 'Last Stand'];

function parseAem(buffer) {
  const view = new DataView(buffer);
  const width = view.getInt32(0, false);
  const height = view.getInt32(4, false);
  const count = width * height;
  const raw = new Uint8Array(buffer, 8, count);
  const tiles = new Uint8Array(count);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {
      const tile = raw[x * height + y];
      tiles[y * width + x] = OLD_TO_NEW_TILE[tile] ?? tile;
    }
  }
  let offset = 8 + count;
  const legacy = view.getInt32(offset, false);
  offset += 4 + Math.max(0, legacy) * 4;
  const unitCount = view.getInt32(offset, false);
  offset += 4;
  const units = [];
  for (let i = 0; i < unitCount && offset + 5 <= view.byteLength; i += 1) {
    const encoded = view.getUint8(offset);
    const x = Math.floor(view.getInt16(offset + 1, false) / 24);
    const y = Math.floor(view.getInt16(offset + 3, false) / 24);
    units.push({ type: encoded % 12, faction: Math.floor(encoded / 12) + 1, x, y });
    offset += 5;
  }
  return { width, height, tiles: Array.from(tiles), units };
}

function toB64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

const unitDataByType = {};
for (let type = 0; type < UNIT_NAMES.length; type += 1) {
  const text = readFileSync(path.join(assetsRoot, `metadata/units/${UNIT_NAMES[type]}.unit`), 'utf8');
  const parsed = parseUnit(text);
  unitDataByType[String(type)] = { name: UNIT_NAMES[type], ...parsed };
}

const tileset = parseTileset(readFileSync(path.join(assetsRoot, 'metadata/tiles/tiles0.prop'), 'utf8'));

const maps = {};
const loadDir = (dir, ids, names) => {
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    const file = path.join(assetsRoot, `maps/${dir}/${id}.aem`);
    const buffer = readFileSync(file);
    const parsed = parseAem(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    maps[id] = { id, name: names[i], width: parsed.width, height: parsed.height, tilesB64: toB64(parsed.tiles), units: parsed.units };
  }
};
loadDir('skirmish', Array.from({ length: 12 }, (_, i) => `s${i}`), SKIRMISH_NAMES);
loadDir('campaign', Array.from({ length: 8 }, (_, i) => `m${i}`), CAMPAIGN_NAMES);

const out = { unitDataByType, tileset, maps };
writeFileSync(path.join(outDir, 'game-data.json'), JSON.stringify(out));
console.log(`game-data.json written: ${Object.keys(maps).length} maps, ${Object.keys(unitDataByType).length} units`);
