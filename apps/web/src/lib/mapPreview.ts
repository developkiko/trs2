import { TILE_SIZE, type SkirmishMap } from '@trs/shared';
import type { AssetManager } from '@trs/renderer';

/** Draw one runtime tile id (incl. buildings/virtual ids) with real tile art. */
export function drawMapTile(ctx: CanvasRenderingContext2D, assets: AssetManager, rawTile: number, px: number, py: number): void {
  // normalize legacy AE2 building ids so question-mark art never shows in previews
  const tile = rawTile === 38 ? 99 : rawTile >= 39 && rawTile <= 46 ? 100 + (rawTile - 39) : rawTile;
  if (tile <= 30) {
    const image = assets.tiles.get(tile);
    if (image) ctx.drawImage(image, px, py);
    return;
  }
  const ui = (key: string) => assets.uiImages.get(key);
  let image: HTMLImageElement | undefined;
  if (tile === 36) image = ui('willage1');
  else if (tile === 37) image = ui('willage2');
  else if (tile === 99) image = ui('castle1');
  else if (tile >= 100 && tile < 112) {
    const owner = Math.floor((tile - 100) / 2);
    image = tile % 2 === 1 ? ui(`castle${owner + 2}`) : ui(`willage${owner + 3}`);
  } else if (tile >= 31 && tile <= 35) image = ui(`build${tile - 30}`);
  else if (tile >= 120 && tile < 126) image = assets.tiles.get(36);
  else if (tile >= 38 && tile <= 46) {
    const owner = Math.floor((tile - 38) / 2);
    image = (tile - 38) % 2 === 1 ? ui(`castle${owner + 2}`) : ui(`willage${owner + 3}`);
  }
  if (image) ctx.drawImage(image, px, py, TILE_SIZE, TILE_SIZE);
}

/** Full map preview: tiles + unit sprites (row-major tiles, 1-based unit factions). */
export function drawMapPreview(ctx: CanvasRenderingContext2D, assets: AssetManager, map: SkirmishMap): void {
  ctx.imageSmoothingEnabled = false;
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      drawMapTile(ctx, assets, map.tiles[y * map.width + x], x * TILE_SIZE, y * TILE_SIZE);
    }
  }
  for (const unit of map.units) {
    const sheet = assets.unitImages.get(assets.getFactionName(unit.faction - 1));
    if (sheet) ctx.drawImage(sheet, unit.type * TILE_SIZE, 0, TILE_SIZE, TILE_SIZE, unit.x * TILE_SIZE, unit.y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
  }
}

/** Build a SkirmishMap from the cloud storage shape ({tilesB64, units}). */
export function cloudDataToMap(id: string, name: string, width: number, height: number, data: { tilesB64: string; units?: Array<{ type: number; faction: number; x: number; y: number }> }): SkirmishMap {
  const binary = atob(data.tilesB64);
  const tiles = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) tiles[i] = binary.charCodeAt(i);
  return { id, name, width, height, tiles, units: data.units ?? [] };
}
