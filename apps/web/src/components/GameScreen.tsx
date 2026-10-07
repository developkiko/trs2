'use client';

import { useEffect, useRef, useState } from 'react';
import FloatingChat from './FloatingChat';
import { CanvasRenderer } from '@trs/renderer';
import { useGameStore } from '@/lib/gameStore';
import Hud from './Hud';
import ActionPanel from './ActionPanel';
import BuyModal from './BuyModal';
import UnitInfoModal from './UnitInfoModal';
import TileInfoModal from './TileInfoModal';
import VictoryOverlay from './VictoryOverlay';
import GameMenuModal from './GameMenuModal';
import BattleLog from './BattleLog';

export default function GameScreen() {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const store = useGameStore;
  const map = useGameStore((state) => state.map);
  const version = useGameStore((state) => state.version);
  const selectedUnitId = useGameStore((state) => state.selectedUnitId);
  const pathPreview = useGameStore((state) => state.pathPreview);
  const attackMode = useGameStore((state) => state.attackMode);
  const turnFlash = useGameStore((state) => state.turnFlash);
  const engine = useGameStore((state) => state.engine);
  const settings = useGameStore((state) => state.settings);
  const [logOpen, setLogOpen] = useState(false);

  const zoomBy = (delta: number) => {
    const current = store.getState();
    if (current.map) rendererRef.current?.changeZoom(current.map, delta);
  };
  const recenterCamera = () => {
    const current = store.getState();
    if (!rendererRef.current || !current.map || !current.engine) return;
    const king = current.engine.units.find((unit) => unit.faction === current.engine!.currentFaction && unit.type === 9)
      ?? current.engine.units.find((unit) => unit.faction === current.engine!.currentFaction);
    if (king) rendererRef.current.centerOn(current.map, king.x, king.y);
    else rendererRef.current.centerOn(current.map, Math.floor(current.map.width / 2), Math.floor(current.map.height / 2));
  };

  useEffect(() => {
    const state = store.getState();
    if (!state.assets || !state.map) return;
    const renderer = new CanvasRenderer(state.assets);
    rendererRef.current = renderer;
    if (typeof window !== 'undefined') {
      (window as unknown as { __renderer?: CanvasRenderer }).__renderer = renderer;
    }
    const host = hostRef.current;
    if (!host) return;
    host.appendChild(renderer.canvas);
    renderer.resize();
    renderer.fitMap(state.map);

    let raf = 0;
    const loop = () => {
      const current = store.getState();
      if (!current.engine || !current.map) return;
      renderer.resize();

      // consume fx queue
      const queue = current.fxQueue;
      if (queue.length > 0) {
        for (const fx of queue) {
          if (fx.kind === 'hit') renderer.addHitEffect(fx.x, fx.y, 'hit');
          else if (fx.kind === 'spark') renderer.addHitEffect(fx.x, fx.y, 'spark');
          else renderer.addFloatText(fx.x, fx.y, fx.text);
        }
        useGameStore.setState({ fxQueue: [] });
      }

      // animate movement
      for (const unit of current.viewUnits) {
        if (!unit.moving) continue;
        const stillMoving = renderer.updateUnitMovement(unit);
        if (!stillMoving) current.finishMoveAnimation(unit.id);
      }

      const attackTargets = current.attackMode && current.selectedUnitId !== null
        ? current.engine.getAttackTargets(current.selectedUnitId)
        : [];
      const attackIndex = current.attackTargetIndex;
      const attackCells = current.attackMode && current.selectedUnitId !== null
        ? current.engine.computeAttackCells(current.selectedUnitId)
        : [];
      const focus = attackTargets[attackIndex] ?? attackTargets[0];
      renderer.attackCursor = current.attackMode && focus ? { x: focus.x, y: focus.y } : null;

      // selection marker
      for (const unit of current.viewUnits) unit.selected = unit.id === current.selectedUnitId;

      renderer.renderMap(current.map, current.viewUnits, current.pathPreview, current.graves, attackCells, current.inspect);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    // ------------------------------------------------------------- input
    const canvas = renderer.canvas;
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let lastTap = { time: 0, x: -1, y: -1 };

    const tileFromEvent = (event: PointerEvent | MouseEvent) => {
      const current = store.getState();
      if (!current.map) return null;
      return renderer.pointerToTile(current.map, event.clientX, event.clientY);
    };

    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      moved = false;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (dragging) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
        if (moved) {
          const current = store.getState();
          if (current.map) renderer.panBy(current.map, dx, dy);
          lastX = event.clientX;
          lastY = event.clientY;
          return;
        }
      }
      // live cursor tracking for the info panel (hover on desktop)
      const tile = tileFromEvent(event);
      if (tile) {
        renderer.cursor.x = tile.x;
        renderer.cursor.y = tile.y;
        store.getState().setCursorTile(tile);
      }
      const current = store.getState();
      if (current.attackMode || current.selectedUnitId === null || !current.map) return;
      if (tile && current.viewUnits.some((unit) => unit.moving)) return;
      if (tile) current.updatePreview(tile.x, tile.y);
    };

    const onPointerUp = (event: PointerEvent) => {
      const wasDragging = dragging;
      dragging = false;
      if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (!wasDragging || moved) return;
      const current = store.getState();
      const engineState = current.engine;
      if (!engineState || !current.map) return;
      const tile = tileFromEvent(event);
      if (!tile) return;
      renderer.cursor.x = tile.x;
      renderer.cursor.y = tile.y;
      current.setCursorTile(tile);
      current.clearInspect();

      if (current.aiBusy) return;

      // double-tap/click on the selected unit finishes its turn
      const now = Date.now();
      const isDoubleTap = lastTap.x === tile.x && lastTap.y === tile.y && now - lastTap.time < 350;
      lastTap = { time: now, x: tile.x, y: tile.y };
      const tappedUnit = engineState.unitAt(tile.x, tile.y);
      if (isDoubleTap && current.settings.dblTapFinish && tappedUnit && tappedUnit.id === current.selectedUnitId && !tappedUnit.finished) {
        current.waitUnit();
        return;
      }

      if (current.attackMode && current.selectedUnitId !== null) {
        const targets = engineState.getAttackTargets(current.selectedUnitId);
        const hit = targets.find((target) => target.x === tile.x && target.y === tile.y);
        if (hit) {
          const index = targets.indexOf(hit);
          useGameStore.setState({ attackTargetIndex: index });
          current.attackCurrentTarget();
          return;
        }
        if (engineState.canSiegeTile(current.selectedUnitId, tile.x, tile.y)) {
          current.doSiege(tile.x, tile.y);
          return;
        }
        useGameStore.setState({ attackMode: false });
        return;
      }

      const occupant = engineState.unitAt(tile.x, tile.y);
      const selected = current.selectedUnitId !== null ? engineState.getUnit(current.selectedUnitId) : null;

      // (re)build the move preview for the tapped tile — touch devices get no
      // prior pointermove, so the path must be computed at tap time
      if (selected && !selected.moved && !selected.finished) {
        current.updatePreview(tile.x, tile.y);
      }
      const preview = store.getState().pathPreview;
      if (selected && !selected.moved && preview?.end && preview.end.x === tile.x && preview.end.y === tile.y) {
        current.confirmMove(tile.x, tile.y);
        return;
      }

      // tapping outside the grid cancels: a moved unit returns to its origin,
      // an unmoved one just drops the move grid (selection stays)
      if (selected && !selected.finished && current.lockedUnitId === selected.id
          && (tile.x !== selected.x || tile.y !== selected.y)) {
        if (selected.moved) {
          current.cancelMove();
          return;
        }
        if (store.getState().pathPreview) {
          useGameStore.setState({ pathPreview: null });
          return;
        }
      }

      // own castle: open the buy dialog straight away (LMB, item 6) unless an
      // own active unit stands there (that unit gets selected first)
      const tileId = current.map.tiles[tile.y * current.map.width + tile.x] ?? 0;
      const tileType = engineState.getTileType(tileId);
      const owner = tileType === 9 ? (tileId >= 100 && tileId < 112 ? ((tileId - 100) >> 1) + 1 : tileId === 99 ? 0 : 0) : -1;
      const isOwnCastle = tileType === 9 && owner === engineState.currentFaction + 1;
      const activeOwnUnit = occupant && occupant.faction === engineState.currentFaction && !occupant.finished;
      if (isOwnCastle && !activeOwnUnit) {
        useGameStore.setState({ buyModal: { open: true, x: tile.x, y: tile.y } });
        return;
      }

      if (occupant && occupant.faction === engineState.currentFaction && !occupant.finished) {
        current.selectUnit(occupant.id);
        return;
      }

      if (selected) {
        current.selectUnit(null);
        return;
      }
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      const current = store.getState();
      if (!current.engine || !current.map) return;
      const tile = tileFromEvent(event);
      if (!tile) return;

      // RMB while a move grid is up cancels it: a moved unit returns to its
      // origin, an unmoved one just drops the grid (original behaviour)
      const selected = current.selectedUnitId !== null ? current.engine.getUnit(current.selectedUnitId) : null;
      if (selected && !selected.finished && current.lockedUnitId === selected.id) {
        if (selected.moved) {
          current.cancelMove();
          return;
        }
        if (current.pathPreview) {
          useGameStore.setState({ pathPreview: null });
          return;
        }
      }

      // inspect any unit: yellow move grid + translucent attack edges
      const unit = current.engine.unitAt(tile.x, tile.y);
      if (unit) current.inspectUnit(unit.id);
      else current.clearInspect();
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const current = store.getState();
      if (current.map) renderer.changeZoom(current.map, event.deltaY < 0 ? 0.25 : -0.25);
    };

    const onKey = (event: KeyboardEvent) => {
      const current = store.getState();
      if (!current.engine || !current.map) return;
      if (current.aiBusy && event.key !== 'Escape') return;
      switch (event.key) {
        case 'Escape':
          if (current.inspect) current.clearInspect();
          else if (current.gameMenuOpen) current.setGameMenuOpen(false);
          else if (current.lockedUnitId === null) current.selectUnit(null);
          useGameStore.setState({ attackMode: false });
          break;
        case 'Enter':
          if (current.attackMode) current.attackCurrentTarget();
          else current.endTurn();
          break;
        case 'a':
        case 'A':
        case 'ф':
        case 'Ф':
          if (current.selectedUnitId !== null) current.enterAttackMode();
          break;
        case ' ':
          if (current.selectedUnitId !== null) current.waitUnit();
          break;
        case 'Tab':
          event.preventDefault();
          if (current.attackMode) current.cycleAttackTarget(event.shiftKey ? -1 : 1);
          break;
        default:
          break;
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      renderer.canvas.remove();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // apply the background setting (snow / water / color)
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (settings.backgroundMode === 'color') {
      renderer.setBackground({ mode: 'color', color: settings.backgroundColor });
    } else if (settings.backgroundMode === 'water') {
      renderer.setBackground({ mode: 'sea', color: '#0d2c52' });
    } else {
      renderer.setBackground({ mode: 'snow', color: '#c9d4dc' });
    }
  }, [settings.backgroundMode, settings.backgroundColor]);

  // re-center camera on new turn
  useEffect(() => {
    if (!rendererRef.current || !engine || !map) return;
    const king = engine.units.find((unit) => unit.faction === engine.currentFaction && unit.type === 9)
      ?? engine.units.find((unit) => unit.faction === engine.currentFaction);
    if (king) rendererRef.current.centerOn(map, king.x, king.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine?.currentFaction, turnFlash?.id]);

  // follow AI-acted units / locked unit after move
  const aiFocusUnitId = useGameStore((state) => state.aiFocusUnitId);
  const lockedUnitId = useGameStore((state) => state.lockedUnitId);
  useEffect(() => {
    if (!rendererRef.current || !engine || !map) return;
    const focusId = aiFocusUnitId ?? lockedUnitId;
    if (focusId === null) return;
    const unit = engine.getUnit(focusId);
    if (unit) rendererRef.current.centerOn(map, unit.x, unit.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiFocusUnitId, lockedUnitId]);

  useEffect(() => {
    if (!turnFlash) return;
    const timer = setTimeout(() => useGameStore.setState({ turnFlash: null }), 1500);
    return () => clearTimeout(timer);
  }, [turnFlash]);

  const intentError = useGameStore((state) => state.intentError);
  const intentErrorAt = useGameStore((state) => state.intentErrorAt);
  useEffect(() => {
    if (!intentError) return;
    const timer = setTimeout(() => useGameStore.setState({ intentError: null }), 1800);
    return () => clearTimeout(timer);
  }, [intentError, intentErrorAt]);

  void version;
  void selectedUnitId;
  void pathPreview;
  void attackMode;

  return (
    <div className="gameShell">
      <Hud />
      <FloatingChat />
      <div className="canvasArea">
        <div ref={hostRef} className="canvasHost" />
        <div className="mapSideControls">
          <button className="sideControlBtn" title={useGameStore.getState().lang === 'ru' ? 'Приблизить' : 'Zoom in'} onClick={() => zoomBy(0.25)}>+</button>
          <button className="sideControlBtn" title={useGameStore.getState().lang === 'ru' ? 'Отдалить' : 'Zoom out'} onClick={() => zoomBy(-0.25)}>−</button>
          <button className="sideControlBtn" title={useGameStore.getState().lang === 'ru' ? 'К текущему юниту' : 'Center on the current unit'} onClick={recenterCamera}>⌖</button>
          <button className="sideControlBtn" title={useGameStore.getState().lang === 'ru' ? 'Журнал боя' : 'Battle log'} onClick={() => setLogOpen(!logOpen)}>≡</button>
        </div>
        <BattleLog open={logOpen} onClose={() => setLogOpen(false)} />
      </div>
      <ActionPanel rendererRef={rendererRef} />
      <BuyModal />
      <UnitInfoModal />
      <TileInfoModal />
      <GameMenuModal />
      {turnFlash && (
        <div className="turnFlash" key={turnFlash.id} style={{ ['--flash-color' as string]: `rgb(var(--fc-${['blue', 'red', 'green', 'black', 'yellow', 'violet'][turnFlash.faction]}))` }}>
          {useGameStore.getState().lang === 'ru' ? 'Ход' : 'Turn'} «{turnFlash.label}»
        </div>
      )}
      {intentError && (
        <div className="intentErrorToast" key={intentErrorAt}>
          {(() => {
            const ru = useGameStore.getState().lang === 'ru';
            const reason: Record<string, string> = {
              'intent:not-your-turn': ru ? 'Сейчас не твой ход' : 'Not your turn',
              'intent:moved': ru ? 'Юнит уже ходил' : 'Unit already moved',
              'intent:finished': ru ? 'Юнит завершил ход' : 'Unit finished',
              'intent:busy-tile': ru ? 'Клетка занята' : 'Tile is busy',
              'intent:invalid-target': ru ? 'Недопустимая цель' : 'Invalid target',
            };
            return reason[intentError] ?? (ru ? 'Действие отклонено' : 'Action rejected');
          })()}
        </div>
      )}
      <VictoryOverlay />
    </div>
  );
}
