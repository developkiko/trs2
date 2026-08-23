export function mainTileToMiniIdx(tile: number): number {
  if (tile === 36 || tile === 37) return 8;
  if (tile === 99) return 15;
  if (tile >= 120 && tile < 126) return 8;
  if (tile >= 100 && tile < 112) {
    const owner = Math.floor((tile - 100) / 2);
    const isCastle = tile % 2 === 1;
    return isCastle ? 16 + owner : 9 + owner;
  }
  if (tile >= 28 && tile <= 30) return 6;
  if (tile >= 21 && tile <= 27) return 0;
  if (tile === 17) return 1;
  if (tile >= 15 && tile <= 16) return 2;
  if (tile === 18) return 3;
  if (tile === 19 || tile === 20) return 4;
  if (tile >= 0 && tile <= 14) return 5;
  return 7;
}

export function getBuildingOwner(tile: number): number {
  if (tile === 99) return 0;
  if (tile >= 31 && tile <= 37) return 0;
  if (tile >= 100 && tile < 112) return ((tile - 100) >> 1) + 1;
  if (tile >= 120 && tile < 126) return tile - 119;
  return -1;
}

export function customVillageTile(faction: number): number {
  return 100 + faction * 2;
}

export function customCastleTile(faction: number): number {
  return 101 + faction * 2;
}
export function customRuinsTile(faction: number): number {
  return 120 + faction;
}

export function factionCssColor(faction: number): string {
  return ['60, 147, 229', '216, 41, 103', '63, 178, 75', '32, 32, 32', '255, 217, 58', '173, 100, 255'][faction] ?? '60, 147, 229';
}

export function factionMiniColor(faction: number): string {
  return ['#3c93e5', '#d82967', '#3fb24b', '#333333', '#ffd93a', '#ad64ff'][faction] ?? '#fff';
}
