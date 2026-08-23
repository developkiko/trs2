'use client';

import { useMemo } from 'react';
import { ALL_FACTION_NAMES, mainTileToMiniIdx } from '@trs/shared';
import { tr, useGameStore, type SetupSlot } from '@/lib/gameStore';

function MapPreview({ mapId }: { mapId: string }) {
  const assets = useGameStore((state) => state.assets);
  const mapList = useGameStore((state) => state.mapList);
  const campaignList = useGameStore((state) => state.campaignList);
  const userMaps = useGameStore((state) => state.userMaps);
  const cloudMaps = useGameStore((state) => state.cloudMaps);
  const map = useMemo(
    () => [...mapList, ...campaignList, ...userMaps, ...cloudMaps.map((entry) => entry.map).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))].find((candidate) => candidate.id === mapId),
    [mapId, mapList, campaignList, userMaps, cloudMaps],
  );
  if (!map || !assets) return null;
  const scale = map.width <= 20 ? 4 : 3;
  return (
    <div
      className="mapPreviewGrid"
      style={{ gridTemplateColumns: `repeat(${map.width}, ${scale}px)` }}
    >
      {Array.from({ length: map.width * map.height }, (_, index) => {
        const x = index % map.width;
        const y = Math.floor(index / map.width);
        const tile = map.tiles[y * map.width + x];
        const mini = assets.smallTiles.get(mainTileToMiniIdx(tile));
        const unit = map.units.find((candidate) => candidate.x === x && candidate.y === y);
        return (
          <span
            key={index}
            className="mapPreviewCell"
            style={{
              width: scale,
              height: scale,
              backgroundImage: mini ? `url(${mini.src})` : undefined,
              background: unit ? ['#3c93e5', '#d82967', '#3fb24b', '#202020', '#ffd93a', '#ad64ff'][unit.faction] : undefined,
            }}
          />
        );
      })}
    </div>
  );
}

export default function SetupScreen() {
  const lang = useGameStore((state) => state.lang);
  const setup = useGameStore((state) => state.setup);
  const mapList = useGameStore((state) => state.mapList);
  const campaignList = useGameStore((state) => state.campaignList);
  const userMaps = useGameStore((state) => state.userMaps);
  const cloudMaps = useGameStore((state) => state.cloudMaps);
  const updateSetup = useGameStore((state) => state.updateSetup);
  const updateSlot = useGameStore((state) => state.updateSlot);
  const startBattle = useGameStore((state) => state.startBattle);
  const setScreen = useGameStore((state) => state.setScreen);

  if (!setup) return null;
  const allMaps = [...mapList, ...campaignList];
  const activeSlots = setup.slots.filter((slot) => slot.controller !== 'closed');
  const teamsValid = new Set(activeSlots.map((slot) => slot.team)).size >= 2;

  const swapSlotColor = (index: number, dir: number) => {
    const used = setup.slots.map((slot) => slot.color);
    const current = ALL_FACTION_NAMES.indexOf(setup.slots[index].color as (typeof ALL_FACTION_NAMES)[number]);
    let next = current;
    for (let step = 1; step <= ALL_FACTION_NAMES.length; step += 1) {
      next = (current + dir * step + ALL_FACTION_NAMES.length * 2) % ALL_FACTION_NAMES.length;
      if (!used.includes(ALL_FACTION_NAMES[next])) break;
    }
    const color = ALL_FACTION_NAMES[next];
    updateSlot(index, { color });
  };

  return (
    <main className="menuShell wide">
      <div className="panel setupPanel">
        <h1 className="panelTitle">{tr(lang, 'localBattle')}</h1>

        <div className="setupGrid">
          <section className="setupMaps">
            <h3>{tr(lang, 'skirmishMaps')}</h3>
            <div className="mapList">
              {mapList.map((map) => (
                <button
                  key={map.id}
                  className={`mapRow${setup.mapId === map.id ? ' selected' : ''}`}
                  onClick={() => useGameStore.getState().openSetup(map.id)}
                >
                  {map.name}
                </button>
              ))}
            </div>
            <h3>{tr(lang, 'campaignMaps')}</h3>
            <div className="mapList">
              {campaignList.map((map) => (
                <button
                  key={map.id}
                  className={`mapRow${setup.mapId === map.id ? ' selected' : ''}`}
                  onClick={() => useGameStore.getState().openSetup(map.id)}
                >
                  {map.name}
                </button>
              ))}
            </div>
            {userMaps.length > 0 && (
              <>
                <h3>{lang === 'ru' ? 'Мои карты' : 'My maps'}</h3>
                <div className="mapList">
                  {userMaps.map((map) => (
                    <button
                      key={map.id}
                      className={`mapRow userMap${setup.mapId === map.id ? ' selected' : ''}`}
                      onClick={() => useGameStore.getState().openSetup(map.id)}
                    >
                      {map.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            {cloudMaps.length > 0 && (
              <>
                <h3>{lang === 'ru' ? 'Облако' : 'Cloud'}</h3>
                <div className="mapList">
                  {cloudMaps.filter((entry) => entry.map).map((entry) => (
                    <button
                      key={entry.id}
                      className={`mapRow userMap${setup.mapId === entry.id ? ' selected' : ''}`}
                      onClick={() => useGameStore.getState().openSetup(entry.id)}
                    >
                      ☁ {entry.name}
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="setupPreview">
            <MapPreview mapId={setup.mapId} />
          </section>

          <section className="setupParams">
            <label className="fieldLabel">
              {tr(lang, 'startingMoney')}
              <input
                className="fieldInput"
                type="number"
                min={100}
                max={200000}
                step={100}
                value={setup.money}
                onChange={(event) => updateSetup({ money: Math.max(100, Math.min(200000, Number(event.target.value) || 100)) })}
              />
            </label>
            <label className="fieldLabel">
              {tr(lang, 'maxUnits')}
              <input
                className="fieldInput"
                type="number"
                min={5}
                max={200}
                value={setup.maxUnits}
                onChange={(event) => updateSetup({ maxUnits: Math.max(5, Math.min(200, Number(event.target.value) || 5)) })}
              />
            </label>
            <label className="fieldLabel">
              {tr(lang, 'graveLife')}
              <input
                className="fieldInput"
                type="number"
                min={1}
                max={9}
                value={setup.graveLife}
                onChange={(event) => updateSetup({ graveLife: Math.max(1, Math.min(9, Number(event.target.value) || 3)) })}
              />
            </label>
          </section>
        </div>

        <div className="slotList">
          {setup.slots.map((slot: SetupSlot, index) => (
            <div key={index} className={`slotRow${slot.controller === 'closed' ? ' closed' : ''}`}>
              <button className="colorSwap" onClick={() => swapSlotColor(index, 1)} title={slot.color}>
                <span className={`playerSquare ${slot.color}`} />
              </button>
              <input
                className="slotName"
                value={slot.nickname ?? ''}
                placeholder={`P${index + 1}`}
                maxLength={12}
                onChange={(event) => updateSlot(index, { nickname: event.target.value })}
              />
              <div className="segRow">
                <button className={`segBtn${slot.controller === 'human' ? ' on' : ''}`} onClick={() => updateSlot(index, { controller: 'human' })}>{tr(lang, 'human')}</button>
                <button className={`segBtn${slot.controller === 'ai' ? ' on' : ''}`} onClick={() => updateSlot(index, { controller: 'ai' })}>{tr(lang, 'ai')}</button>
                <button className={`segBtn${slot.controller === 'closed' ? ' on' : ''}`} onClick={() => updateSlot(index, { controller: 'closed' })}>{tr(lang, 'closed')}</button>
              </div>
              <div className="segRow">
                {[1, 2, 3, 4].map((team) => (
                  <button
                    key={team}
                    className={`segBtn${slot.team === team ? ' on' : ''}`}
                    onClick={() => updateSlot(index, { team })}
                  >
                    {team}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="modalControls">
          <button className="menuButton" disabled={!teamsValid} onClick={startBattle}>
            {tr(lang, 'start')}
          </button>
          <button className="menuButton secondary" onClick={() => setScreen('menu')}>
            {tr(lang, 'back')}
          </button>
        </div>
        {!teamsValid && <div className="setupWarn">{lang === 'ru' ? 'Нужно минимум 2 команды' : 'At least 2 teams required'}</div>}
      </div>
    </main>
  );
}
