'use client';

import { TILE_LABELS, getBuildingOwner } from '@trs/shared';
import { tr, useGameStore } from '@/lib/gameStore';

const FACTION_NAMES_RU = ['синих', 'красных', 'зелёных', 'чёрных', 'жёлтых', 'фиолетовых'];
const FACTION_NAMES_EN = ['blue', 'red', 'green', 'black', 'yellow', 'violet'];

export default function TileInfoModal() {
  const lang = useGameStore((state) => state.lang);
  const engine = useGameStore((state) => state.engine);
  const map = useGameStore((state) => state.map);
  const assets = useGameStore((state) => state.assets);
  const tileInfo = useGameStore((state) => state.tileInfo);

  if (!engine || !map || !assets || !tileInfo?.open) return null;
  const index = tileInfo.y * map.width + tileInfo.x;
  const tile = map.tiles[index] ?? 0;
  const tileType = engine.getTileType(tile);
  const def = engine.getTerrainDefence(tile);
  const owner = getBuildingOwner(tile);
  const terrainName = (lang === 'ru'
    ? ['Дорога', 'Снег', 'Лес', 'Холм', 'Гора', 'Вода', 'Мост', 'Деревня', 'Руины', 'Замок', 'Вулкан', 'Снег']
    : ['Road', 'Snow', 'Forest', 'Hill', 'Mountain', 'Water', 'Bridge', 'Village', 'Ruins', 'Castle', 'Volcano', 'Snow'])[tileType];

  const fullLabel = TILE_LABELS[lang][tile] ?? terrainName;

  return (
    <div className="modalBackdrop" onClick={() => useGameStore.setState({ tileInfo: null })}>
      <div className="panel infoPanel" onClick={(event) => event.stopPropagation()}>
        <h2 className="panelTitle">{fullLabel} ({tileInfo.x}, {tileInfo.y})</h2>
        <div className="infoPanelBody">
          <dl className="statGrid">
            <div><dt>{tr(lang, 'tileName')}</dt><dd>{terrainName}</dd></div>
            <div><dt>{tr(lang, 'bonus')}</dt><dd>+{def}</dd></div>
            {owner > 0 && (
              <div>
                <dt>{tr(lang, 'ownerShort')}</dt>
                <dd>{lang === 'ru' ? FACTION_NAMES_RU[owner - 1] : FACTION_NAMES_EN[owner - 1]}</dd>
              </div>
            )}
          </dl>
        </div>
        <div className="modalControls">
          <button className="menuButton" onClick={() => useGameStore.setState({ tileInfo: null })}>{tr(lang, 'close')}</button>
        </div>
      </div>
    </div>
  );
}
