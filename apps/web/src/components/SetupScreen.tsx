'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasRenderer } from '@trs/renderer';
import type { AssetManager } from '@trs/renderer';
import { TILE_SIZE } from '@trs/shared';
import { ALL_FACTION_NAMES, mainTileToMiniIdx } from '@trs/shared';
import { tr, useGameStore, type SetupSlot, type VictoryMode } from '@/lib/gameStore';
import { IconStar, IconCancel } from './icons';

function drawTileImage(ctx: CanvasRenderingContext2D, assets: AssetManager, rawTile: number, px: number, py: number): void {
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

/** Real-tile map preview: wheel/pinch zoom + drag pan, clamped to parent. */
function MapPreviewCanvas({ mapId }: { mapId: string }) {
  const assets = useGameStore((state) => state.assets);
  const mapList = useGameStore((state) => state.mapList);
  const campaignList = useGameStore((state) => state.campaignList);
  const userMaps = useGameStore((state) => state.userMaps);
  const cloudMaps = useGameStore((state) => state.cloudMaps);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number } | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<number | null>(null);
  const [, force] = useState(0);

  const map = useMemo(
    () => [...mapList, ...campaignList, ...userMaps, ...cloudMaps.map((entry) => entry.map).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))].find((candidate) => candidate.id === mapId),
    [mapId, mapList, campaignList, userMaps, cloudMaps],
  );

  const render = () => {
    const canvas = canvasRef.current;
    if (!canvas || !map || !assets) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = map.width * TILE_SIZE;
    canvas.height = map.height * TILE_SIZE;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        drawTileImage(ctx, assets, map.tiles[y * map.width + x], x * TILE_SIZE, y * TILE_SIZE);
      }
    }
    for (const unit of map.units) {
      const sheet = assets.unitImages.get(assets.getFactionName(unit.faction - 1));
      if (sheet) ctx.drawImage(sheet, unit.type * TILE_SIZE, 0, TILE_SIZE, TILE_SIZE, unit.x * TILE_SIZE, unit.y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    }
    force((n) => n + 1);
  };

  useEffect(render, [map, assets]);

  if (!map || !assets) return null;

  const host = canvasRef.current?.parentElement;
  const hostW = host?.clientWidth ?? 260;
  const hostH = host?.clientHeight ?? 200;
  const fit = Math.min(hostW / (map.width * TILE_SIZE), hostH / (map.height * TILE_SIZE), 2);
  const scale = fit * zoomRef.current;
  const drawW = map.width * TILE_SIZE * scale;
  const drawH = map.height * TILE_SIZE * scale;
  // clamp pan so edges never leave the host while the map is bigger than it
  const maxX = Math.max(0, (drawW - hostW) / 2);
  const maxY = Math.max(0, (drawH - hostH) / 2);
  panRef.current.x = Math.max(-maxX, Math.min(maxX, panRef.current.x));
  panRef.current.y = Math.max(-maxY, Math.min(maxY, panRef.current.y));

  const onWheel = (event: React.WheelEvent) => {
    event.preventDefault();
    zoomRef.current = Math.max(1, Math.min(4, zoomRef.current * (event.deltaY < 0 ? 1.15 : 1 / 1.15)));
    force((n) => n + 1);
  };

  const onPointerDown = (event: React.PointerEvent) => {
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    if (pointersRef.current.size === 1) {
      dragRef.current = { active: true, x: event.clientX, y: event.clientY };
    } else if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = Math.hypot(a.x - b.x, a.y - b.y);
      dragRef.current = null;
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinchRef.current !== null && pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      zoomRef.current = Math.max(1, Math.min(4, zoomRef.current * (distance / (pinchRef.current || distance))));
      pinchRef.current = distance;
      force((n) => n + 1);
      return;
    }
    if (dragRef.current?.active) {
      panRef.current.x += event.clientX - dragRef.current.x;
      panRef.current.y += event.clientY - dragRef.current.y;
      dragRef.current = { active: true, x: event.clientX, y: event.clientY };
      force((n) => n + 1);
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) dragRef.current = null;
  };

  return (
    <div className="previewHost" onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      <canvas
        ref={canvasRef}
        className="previewCanvas"
        style={{
          width: drawW,
          height: drawH,
          transform: `translate(${panRef.current.x}px, ${panRef.current.y}px)`,
        }}
      />
      <span className="previewHint">{useGameStore.getState().lang === 'ru' ? 'колесо / щипок — зум' : 'wheel / pinch to zoom'}</span>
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
  const saves = useGameStore((state) => state.saves);
  const loadSave = useGameStore((state) => state.loadSave);
  const deleteSave = useGameStore((state) => state.deleteSave);
  const updateSetup = useGameStore((state) => state.updateSetup);
  const updateSlot = useGameStore((state) => state.updateSlot);
  const startBattle = useGameStore((state) => state.startBattle);
  const setScreen = useGameStore((state) => state.setScreen);

  if (!setup) return null;
  const ru = lang === 'ru';
  const adminMaps = cloudMaps.filter((entry) => entry.map && (entry.visibility === 'official' || entry.visibility === 'public'));
  const allMaps = [...mapList, ...campaignList, ...adminMaps.map((entry) => entry.map as NonNullable<typeof entry.map>), ...userMaps];
  const activeSlots = setup.slots.filter((slot) => slot.controller !== 'closed');
  const teamsValid = new Set(activeSlots.map((slot) => slot.team)).size >= 2;

  const victoryOptions: Array<{ value: VictoryMode; label: string }> = [
    { value: 'default', label: ru ? 'Классика (уничтожение)' : 'Classic (elimination)' },
    { value: 'kings', label: ru ? 'Убить героя' : 'Kill hero' },
    { value: 'castles', label: ru ? 'Захват всех замков' : 'Capture all castles' },
    { value: 'both', label: ru ? 'Оба' : 'Both' },
  ];
  const killsEnabled = setup.victoryMode === 'kings' || setup.victoryMode === 'both';

  const swapSlotColor = (index: number, dir: number) => {
    const used = setup.slots.map((slot) => slot.color);
    const current = ALL_FACTION_NAMES.indexOf(setup.slots[index].color as (typeof ALL_FACTION_NAMES)[number]);
    let next = current;
    for (let step = 1; step <= ALL_FACTION_NAMES.length; step += 1) {
      next = (current + dir * step + ALL_FACTION_NAMES.length * 2) % ALL_FACTION_NAMES.length;
      if (!used.includes(ALL_FACTION_NAMES[next])) break;
    }
    updateSlot(index, { color: ALL_FACTION_NAMES[next] });
  };

  return (
    <main className="menuShell wide">
      <div className="panel setupPanel">
        <h1 className="panelTitle">{tr(lang, 'localBattle')}</h1>

        <div className="setupGrid">
          <section className="setupMaps">
            <h3>{ru ? 'Карты' : 'Maps'}</h3>
            <div className="mapList">
              {allMaps.map((map) => (
                <button
                  key={map.id}
                  className={`mapRow${setup.mapId === map.id ? ' selected' : ''}${map.id.startsWith('user:') ? ' userMap' : ''}${map.id.startsWith('cloud:') ? ' cloudMap' : ''}`}
                  onClick={() => useGameStore.getState().openSetup(map.id)}
                >
                  {map.id.startsWith('cloud:') ? <IconStar size={11} /> : null}{map.name}
                </button>
              ))}
            </div>

            {saves.length > 0 && (
              <>
                <h3>{ru ? 'Сохранения' : 'Saves'}</h3>
                <div className="saveList">
                  {saves.map((save) => (
                    <div key={save.id} className="saveCard">
                      <button className="saveLoad" onClick={() => loadSave(save.id)}>
                        <span className="saveName">{save.name}</span>
                        <span className="saveDate">{new Date(save.savedAt).toLocaleString()}</span>
                      </button>
                      <button className="saveDelete" onClick={() => deleteSave(save.id)} title={ru ? 'Удалить' : 'Delete'}><IconCancel size={11} /></button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="setupPreview">
            <MapPreviewCanvas mapId={setup.mapId} />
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

        <div className="victoryRow">
          <label className="fieldLabel victoryLabel">
            {ru ? 'Условия победы' : 'Victory conditions'}
            <span className="victoryControls">
              <select
                className="fieldInput victorySelect"
                value={setup.victoryMode}
                onChange={(event) => updateSetup({ victoryMode: event.target.value as VictoryMode })}
              >
                {victoryOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <input
                className="fieldInput victoryKills"
                type="number"
                min={0}
                max={30}
                value={setup.victoryKills}
                disabled={!killsEnabled}
                title={ru ? '0 — бесконечно' : '0 — unlimited'}
                onChange={(event) => updateSetup({ victoryKills: Math.max(0, Math.min(30, Math.round(Number(event.target.value) || 0))) })}
              />
            </span>
          </label>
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
        {!teamsValid && <div className="setupWarn">{ru ? 'Нужно минимум 2 команды' : 'At least 2 teams required'}</div>}
      </div>
    </main>
  );
}
