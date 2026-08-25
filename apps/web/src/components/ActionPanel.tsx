'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { CanvasRenderer } from '@trs/renderer';
import { getBuildingOwner, mainTileToMiniIdx, UNIT_LABELS, TILE_LABELS } from '@trs/shared';
import { ABILITY } from '@trs/engine';
import type { EngineUnit } from '@trs/engine';
import { tr, useGameStore } from '@/lib/gameStore';
import { IconSwords, IconFlag, IconCastle, IconHourglass, IconRaiseSkeleton, IconHammer, IconHeart, IconCoin, IconEndTurn, IconChevronDown, IconChevronUp } from './icons';

interface Props {
  rendererRef: RefObject<CanvasRenderer | null>;
}

const TERRAIN_RU = ['Дорога', 'Снег', 'Лес', 'Холм', 'Гора', 'Вода', 'Мост', 'Деревня', 'Руины', 'Замок', 'Вулкан', 'Снег'];
const TERRAIN_EN = ['Road', 'Snow', 'Forest', 'Hill', 'Mountain', 'Water', 'Bridge', 'Village', 'Ruins', 'Castle', 'Volcano', 'Snow'];

export default function ActionPanel({ rendererRef }: Props) {
  const lang = useGameStore((state) => state.lang);
  const engine = useGameStore((state) => state.engine);
  const map = useGameStore((state) => state.map);
  const version = useGameStore((state) => state.version);
  const selectedUnitId = useGameStore((state) => state.selectedUnitId);
  const attackMode = useGameStore((state) => state.attackMode);
  const cursorTile = useGameStore((state) => state.cursorTile);
  const enterAttackMode = useGameStore((state) => state.enterAttackMode);
  const attackCurrentTarget = useGameStore((state) => state.attackCurrentTarget);
  const capture = useGameStore((state) => state.capture);
  const repairRuin = useGameStore((state) => state.repairRuin);
  const healAlly = useGameStore((state) => state.healAlly);
  const raiseSkeleton = useGameStore((state) => state.raiseSkeleton);
  const waitUnit = useGameStore((state) => state.waitUnit);

  const miniRef = useRef<HTMLCanvasElement>(null);
  const [panelHidden, setPanelHidden] = useState(false);

  const selected = useMemo<EngineUnit | null>(() => {
    if (!engine || selectedUnitId === null) return null;
    return engine.getUnit(selectedUnitId);
  }, [engine, selectedUnitId, version]);

  // hover (desktop) / tap (touch) target only — the rows below must not
  // re-shuffle when a unit appears or disappears under the cursor
  const tileUnderCursor = cursorTile;

  // minimap render
  useEffect(() => {
    const canvas = miniRef.current;
    const assets = useGameStore.getState().assets;
    if (!canvas || !map || !assets || !engine) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = Math.max(1, Math.min(Math.max(1, Math.floor(180 / map.width)), Math.max(1, Math.floor(140 / map.height)), 4));
    canvas.width = map.width * scale;
    canvas.height = map.height * scale;
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        const tile = map.tiles[y * map.width + x];
        const mini = assets.smallTiles.get(mainTileToMiniIdx(tile));
        if (mini) {
          ctx.drawImage(mini, x * scale, y * scale, scale, scale);
        } else {
          const terrainType = engine.getTileType(tile);
          ctx.fillStyle = ['#12345d', '#12345d', '#1d3a24', '#2a2a30', '#3a3a42', '#0d2c52', '#4a3a26', '#3a3222', '#3a3222', '#333'][terrainType] ?? '#222';
          ctx.fillRect(x * scale, y * scale, scale, scale);
        }
      }
    }
    for (const unit of engine.units) {
      ctx.fillStyle = ['#3c93e5', '#d82967', '#3fb24b', '#202020', '#ffd93a', '#ad64ff'][unit.faction] ?? '#fff';
      ctx.fillRect(unit.x * scale, unit.y * scale, scale, scale);
    }
    const renderer = rendererRef.current;
    if (renderer) {
      const viewW = renderer.canvas.clientWidth / renderer.camera.zoom / 24;
      const viewH = renderer.canvas.clientHeight / renderer.camera.zoom / 24;
      const x0 = -renderer.camera.x / 24;
      const y0 = -renderer.camera.y / 24;
      ctx.strokeStyle = 'rgba(255, 240, 200, 0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 * scale, y0 * scale, viewW * scale, viewH * scale);
    }
  }, [map, engine, version, rendererRef, panelHidden]);

  if (!engine || !map) return null;

  const faction = engine.currentFaction;
  const gold = engine.gold[faction];
  const income = engine.getIncome(faction);
  const units = engine.countUnits(faction);
  const maxUnits = useGameStore.getState().setup?.maxUnits ?? 50;
  const ru = lang === 'ru';

  const tile = tileUnderCursor ? map.tiles[tileUnderCursor.y * map.width + tileUnderCursor.x] ?? 0 : 0;
  const tileType = engine.getTileType(tile);
  const tileOwner = getBuildingOwner(tile);
  const tileUnit = tileUnderCursor ? engine.unitAt(tileUnderCursor.x, tileUnderCursor.y) : null;
  const terrainName = (ru ? TERRAIN_RU : TERRAIN_EN)[tileType];
  const terrainDef = engine.getTerrainDefence(tile);
  const fullTileLabel = TILE_LABELS[lang][tile] ?? terrainName;

  const isOwnCastle = tileType === 9 && tileOwner === faction + 1;

  const actions: Array<{ key: string; label: ReactNode; danger?: boolean; onClick: () => void; disabled?: boolean }> = [];

  if (attackMode) {
    actions.push({ key: 'confirm', label: <><IconSwords /> {tr(lang, 'attack')}</>, onClick: attackCurrentTarget, danger: true });
    actions.push({ key: 'cancelAtk', label: tr(lang, 'cancel'), onClick: () => useGameStore.setState({ attackMode: false }) });
  } else if (selected && !selected.finished) {
    const hasTargets = engine.getAttackTargets(selected.id).length > 0;
    const canSiege = engine.getSiegeTargets(selected.id).length > 0;
    if ((hasTargets || canSiege) && !(selected.moved && engine.hasAbility(selected.type, 19))) {
      actions.push({ key: 'attack', label: <><IconSwords /> {tr(lang, 'attack')}</>, onClick: enterAttackMode, danger: true });
    }
    const grave = engine.graves.find((candidate) => Math.abs(candidate.x - selected.x) + Math.abs(candidate.y - selected.y) === 1);
    if (engine.hasAbility(selected.type, ABILITY.SUMMON) && grave) {
      actions.push({ key: 'raise', label: <><IconRaiseSkeleton /> {tr(lang, 'revive')}</>, onClick: raiseSkeleton });
    }
    if (map.tiles[selected.y * map.width + selected.x] === 36 && engine.hasAbility(selected.type, ABILITY.SKILLED_REPAIR)) {
      actions.push({ key: 'repairRuin', label: <><IconHammer /> {tr(lang, 'repair')}</>, onClick: repairRuin });
    }
    const selTile = map.tiles[selected.y * map.width + selected.x];
    const selType = engine.getTileType(selTile);
    const selOwner = getBuildingOwner(selTile);
    if ((selType === 7 || selType === 9) && selOwner !== faction + 1) {
      if (selType === 7 && (engine.hasAbility(selected.type, ABILITY.CAPTURE_VILLAGE) || engine.hasAbility(selected.type, ABILITY.KING))) {
        actions.push({ key: 'captureV', label: <><IconFlag /> {tr(lang, 'capture')}</>, onClick: capture });
      }
      if (selType === 9 && engine.hasAbility(selected.type, ABILITY.KING)) {
        actions.push({ key: 'captureC', label: <><IconCastle /> {tr(lang, 'capture')}</>, onClick: capture });
      }
    }
    const allyWounded = engine.units.some((unit) => unit.faction === selected.faction && unit.id !== selected.id && Math.abs(unit.x - selected.x) + Math.abs(unit.y - selected.y) === 1 && unit.hp < unit.maxHp);
    if (engine.hasAbility(selected.type, ABILITY.HEAL) && allyWounded) {
      actions.push({ key: 'heal', label: <><IconHeart /> {tr(lang, 'repair')}</>, onClick: healAlly });
    }
    actions.push({ key: 'wait', label: <><IconHourglass /> {ru ? 'Ждать' : 'Wait'}</>, onClick: waitUnit });
  }

  if (isOwnCastle) {
    actions.push({ key: 'buy', label: <><IconCoin /> {tr(lang, 'buy')}</>, onClick: () => useGameStore.setState({ buyModal: { open: true, x: tileUnderCursor!.x, y: tileUnderCursor!.y } }) });
  }

  return (
    <>
      {!panelHidden && (
        <div className="actionPanel" style={{ ['--turn-color' as string]: `var(--fcb-${['blue', 'red', 'green', 'black', 'yellow', 'violet'][faction]})` }}>
          <div className="endTurnSection">
            <button className="endTurnBtn" onClick={() => useGameStore.getState().endTurn()} title={tr(lang, 'endTurn')}><IconEndTurn size={22} /></button>
          </div>
          <div className="sideSection">
            <canvas
              ref={miniRef}
              className="miniMapCanvas"
              onClick={(event) => {
                const canvas = event.currentTarget;
                const rect = canvas.getBoundingClientRect();
                const tx = Math.floor(((event.clientX - rect.left) / rect.width) * map.width);
                const ty = Math.floor(((event.clientY - rect.top) / rect.height) * map.height);
                rendererRef.current?.centerOn(map, tx, ty);
              }}
            />
            <div className="panelTools">
              <button className="panelTool" onClick={() => setPanelHidden(true)} title={tr(lang, 'hidePanel')}><IconChevronDown /></button>
            </div>
          </div>
          <div className="actionMiddle">
            <div className="middleActions">
              {actions.length === 0 && <span className="noActions">{ru ? 'Выбери юнит или замок' : 'Select a unit or castle'}</span>}
              {actions.map((action) => (
                <button key={action.key} className={`actionBtn${action.danger ? ' danger' : ''}`} onClick={action.onClick} disabled={action.disabled}>
                  {action.label}
                </button>
              ))}
            </div>
            <div className="infoBlock">
              <div className="infoBar playerTinted">
                <span className="infoChip"><IconCoin /> {gold}</span>
                <span className="infoChip dim">+{income}</span>
                <span className="infoChip dim">{units}/{maxUnits}</span>
              </div>
              <div className="infoCards">
                {/* top row: always the unit — hovered/tapped unit or a stable placeholder */}
                <button
                  className="infoRow unitRow"
                  onClick={() => tileUnit && useGameStore.setState({ unitInfo: { open: true, unitId: tileUnit.id } })}
                  disabled={!tileUnit}
                >
                  {tileUnit ? (
                    <>
                      <span
                        className="unit-idle-preview infoSprite"
                        style={{ backgroundImage: `url(/assets/images/units/${['blue', 'red', 'green', 'black', 'yellow', 'violet'][tileUnit.faction]}.png)`, backgroundPositionX: `calc(${tileUnit.type} * var(--u) * -1)` }}
                      />
                      <span className="infoName">
                        {UNIT_LABELS[lang][tileUnit.type]} {Math.round(tileUnit.hp)}/{tileUnit.maxHp} · {ru ? 'лвл' : 'lv'}{tileUnit.level}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="infoSpriteSlot" aria-hidden="true" />
                      <span className="infoName dim">{ru ? '— юнит не выбран —' : '— no unit —'}</span>
                    </>
                  )}
                </button>
                {/* bottom row: always the tile — hovered/tapped terrain */}
                <button
                  className="infoRow tileRow"
                  onClick={() => tileUnderCursor && useGameStore.setState({ tileInfo: { open: true, x: tileUnderCursor.x, y: tileUnderCursor.y } })}
                >
                  <span className="infoName">
                    {tileUnderCursor
                      ? `${fullTileLabel}${terrainDef > 0 ? ` ·${terrainDef}` : ''}`
                      : (ru ? '— тайл не выбран —' : '— no tile —')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {panelHidden && (
        <button className="restorePanelButton" onClick={() => setPanelHidden(false)}><IconChevronUp /></button>
      )}
    </>
  );
}
