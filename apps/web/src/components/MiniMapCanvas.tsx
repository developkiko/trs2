'use client';

import { useEffect, useRef } from 'react';
import type { SkirmishMap } from '@trs/shared';
import type { AssetManager } from '@trs/renderer';
import { mainTileToMiniIdx } from '@trs/shared';
import { useGameStore } from '@/lib/gameStore';
import { tileTypeOfEditor } from '@/lib/editorStore';

const TERRAIN_MINI_COLORS = ['#12345d', '#12345d', '#1d3a24', '#2a2a30', '#3a3a42', '#0d2c52', '#4a3a26', '#3a3222', '#3a3222', '#333'];

/** Static mini-map thumbnail (same tiles as the in-game minimap). */
export default function MiniMapCanvas({ map, units = true, maxWidth = 96, maxHeight = 72 }: {
  map: SkirmishMap | null;
  units?: boolean;
  maxWidth?: number;
  maxHeight?: number;
}) {
  const assets = useGameStore((state) => state.assets);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (!map || !assets) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = Math.max(1, Math.min(Math.floor(maxWidth / map.width), Math.floor(maxHeight / map.height), 4));
    canvas.width = map.width * scale;
    canvas.height = map.height * scale;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        const tile = map.tiles[y * map.width + x];
        const mini = assets.smallTiles.get(mainTileToMiniIdx(tile));
        if (mini) {
          ctx.drawImage(mini, x * scale, y * scale, scale, scale);
        } else {
          ctx.fillStyle = TERRAIN_MINI_COLORS[tileTypeOfEditor(tile)] ?? '#222';
          ctx.fillRect(x * scale, y * scale, scale, scale);
        }
      }
    }
    if (units) {
      for (const unit of map.units) {
        ctx.fillStyle = ['#3c93e5', '#d82967', '#3fb24b', '#202020', '#ffd93a', '#ad64ff'][unit.faction - 1] ?? '#fff';
        ctx.fillRect(unit.x * scale, unit.y * scale, scale, scale);
      }
    }
  }, [map, assets, units, maxWidth, maxHeight]);

  if (!map) return <span className="miniMapPlaceholder" aria-hidden />;
  return <canvas ref={ref} className="miniMapThumb" aria-label={map.name} />;
}

/** Resolve a lobby mapId (official s#/m# or cloud uuid) to a map. */
export function resolveLobbyMap(mapId: string): SkirmishMap | null {
  const state = useGameStore.getState();
  if (!mapId) return null;
  return state.mapList.find((map) => map.id === mapId)
    ?? state.campaignList.find((map) => map.id === mapId)
    ?? state.cloudMaps.find((entry) => entry.id === `cloud:${mapId}`)?.map
    ?? null;
}

export type { AssetManager };
