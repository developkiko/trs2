'use client';

import { useEffect, useRef, useState } from 'react';
import { TILE_SIZE, UNIT_LABELS, type SkirmishMap } from '@trs/shared';
import type { AssetManager } from '@trs/renderer';
import { tr, useGameStore } from '@/lib/gameStore';
import { EDITOR_PALETTE, USER_MAPS_KEY, useEditorStore } from '@/lib/editorStore';
import { IconCancel } from './icons';

function drawEditorTile(ctx: CanvasRenderingContext2D, assets: AssetManager, tile: number, px: number, py: number): void {
  if (tile <= 30) {
    // 0..27 terrain, 28 castle facade, 29/30 vertical/horizontal bridges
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
  else {
    ctx.fillStyle = '#33415c';
    ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
  }
}

export default function EditorScreen() {
  const lang = useGameStore((state) => state.lang);
  const assets = useGameStore((state) => state.assets);
  const mapList = useGameStore((state) => state.mapList);
  const campaignList = useGameStore((state) => state.campaignList);
  const userMaps = useGameStore((state) => state.userMaps);
  const cloudMaps = useGameStore((state) => state.cloudMaps);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const user = useGameStore((state) => state.user);
  const setScreen = useGameStore((state) => state.setScreen);
  const saveUserMap = useGameStore((state) => state.saveUserMapFromEditor);
  const saveCloudMap = useGameStore((state) => state.saveCloudMapFromEditor);
  const deleteUserMap = useGameStore((state) => state.deleteUserMap);

  const editor = useEditorStore((state) => state.editor);
  const dirty = useEditorStore((state) => state.dirty);
  const openNew = useEditorStore((state) => state.openNew);
  const openOfficial = useEditorStore((state) => state.openOfficial);
  const openUser = useEditorStore((state) => state.openUser);
  const openCloud = useEditorStore((state) => state.openCloud);
  const setName = useEditorStore((state) => state.setName);
  const resize = useEditorStore((state) => state.resize);
  const setFaction = useEditorStore((state) => state.setFaction);
  const selectTile = useEditorStore((state) => state.selectTile);
  const selectUnit = useEditorStore((state) => state.selectUnit);
  const paint = useEditorStore((state) => state.paint);
  const undo = useEditorStore((state) => state.undo);
  const selection = useEditorStore((state) => state.selection);
  const setSelection = useEditorStore((state) => state.setSelection);
  const clipboard = useEditorStore((state) => state.clipboard);
  const pasteArmed = useEditorStore((state) => state.pasteArmed);
  const setBrushSize = useEditorStore((state) => state.setBrushSize);
  const copySelection = useEditorStore((state) => state.copySelection);
  const armPaste = useEditorStore((state) => state.armPaste);
  const cancelSelectTools = useEditorStore((state) => state.cancelSelectTools);
  const pasteAt = useEditorStore((state) => state.pasteAt);
  const [selectMode, setSelectMode] = useState(false);
  const dragSelecting = useRef(false);
  const [copiedFlash, setCopiedFlash] = useState('');
  const redo = useEditorStore((state) => state.redo);
  const undoDepth = useEditorStore((state) => state.undoStack.length);
  const redoDepth = useEditorStore((state) => state.redoStack.length);
  const normalizedSave = useEditorStore((state) => state.normalizedSave);
  const exportJson = useEditorStore((state) => state.exportJson);
  const validate = useEditorStore((state) => state.validate);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!editor) return;
    const onKey = (event: KeyboardEvent) => {
      const inInput = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;
      if (event.key === 'Escape') {
        useEditorStore.getState().cancelSelectTools();
        setSelectMode(false);
        return;
      }
      if (inInput) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        useEditorStore.getState().undo();
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        useEditorStore.getState().redo();
      } else if (key === 'c') {
        event.preventDefault();
        const size = useEditorStore.getState().copySelection();
        if (size) setCopiedFlash(`${size.w}×${size.h}`);
        setTimeout(() => setCopiedFlash(''), 1500);
      } else if (key === 'v') {
        event.preventDefault();
        useEditorStore.getState().armPaste();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const painting = useRef(false);
  const [savedNote, setSavedNote] = useState('');
  const [cloudNote, setCloudNote] = useState('');

  const saveCloud = async () => {
    const state = normalizedSave();
    setCloudNote('…');
    const result = await saveCloudMap(state);
    setCloudNote(result.ok ? (lang === 'ru' ? '☁ Сохранено' : '☁ Saved') : `☁ ${result.error}`);
    setTimeout(() => setCloudNote(''), 2200);
  };

  const [userStates, setUserStates] = useState<Array<{ mapId: string; name: string }>>([]);

  useEffect(() => {
    openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep a list of stored editor states for reopening user maps
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(USER_MAPS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      setUserStates(Array.isArray(parsed) ? parsed.map((entry: { mapId: string; name: string }) => ({ mapId: entry.mapId, name: entry.name })) : []);
    } catch {
      setUserStates([]);
    }
  }, [userMaps]);

  // render the editor grid
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !editor || !assets) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = editor.width * TILE_SIZE;
    canvas.height = editor.height * TILE_SIZE;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < editor.height; y += 1) {
      for (let x = 0; x < editor.width; x += 1) {
        const i = y * editor.width + x;
        drawEditorTile(ctx, assets, editor.tiles[i], x * TILE_SIZE, y * TILE_SIZE);
        if (editor.caps[i] === 99) {
          const top = assets.uiImages.get('castletop');
          if (top) ctx.drawImage(top, x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
      }
    }

    // units above tiles
    for (const unit of editor.units) {
      const sheet = assets.unitImages.get(assets.getFactionName(unit.faction - 1));
      if (sheet) ctx.drawImage(sheet, unit.type * TILE_SIZE, 0, TILE_SIZE, TILE_SIZE, unit.x * TILE_SIZE, unit.y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    }

    // grid lines
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= editor.width; x += 1) {
      ctx.beginPath();
      ctx.moveTo(x * TILE_SIZE + 0.5, 0);
      ctx.lineTo(x * TILE_SIZE + 0.5, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= editor.height; y += 1) {
      ctx.beginPath();
      ctx.moveTo(0, y * TILE_SIZE + 0.5);
      ctx.lineTo(canvas.width, y * TILE_SIZE + 0.5);
      ctx.stroke();
    }

    // selection rectangle
    if (selection) {
      const sx = Math.min(selection.x0, selection.x1);
      const sy = Math.min(selection.y0, selection.y1);
      const sw = Math.abs(selection.x1 - selection.x0) + 1;
      const sh = Math.abs(selection.y1 - selection.y0) + 1;
      ctx.strokeStyle = 'rgba(120, 200, 255, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx * TILE_SIZE + 1, sy * TILE_SIZE + 1, sw * TILE_SIZE - 2, sh * TILE_SIZE - 2);
      ctx.setLineDash([]);
    }

    // paste ghost
    if (pasteArmed && clipboard && hover) {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = 'rgba(255, 215, 0, 0.25)';
      ctx.fillRect(hover.x * TILE_SIZE, hover.y * TILE_SIZE, clipboard.w * TILE_SIZE, clipboard.h * TILE_SIZE);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255, 215, 0, 0.9)';
      ctx.lineWidth = 2;
      ctx.strokeRect(hover.x * TILE_SIZE + 1, hover.y * TILE_SIZE + 1, clipboard.w * TILE_SIZE - 2, clipboard.h * TILE_SIZE - 2);
    }

    // hover brush preview
    if (hover && !pasteArmed) {
      ctx.globalAlpha = 0.5;
      if (editor.brushMode === 'tile') {
        const resolved = editor.selectedTile === 100
          ? 100 + editor.selectedFaction * 2
          : editor.selectedTile === 101
            ? 101 + editor.selectedFaction * 2
            : editor.selectedTile;
        drawEditorTile(ctx, assets, resolved, hover.x * TILE_SIZE, hover.y * TILE_SIZE);
      } else {
        const sheet = assets.unitImages.get(assets.getFactionName(editor.selectedFaction));
        if (sheet) ctx.drawImage(sheet, editor.selectedUnitType * TILE_SIZE, 0, TILE_SIZE, TILE_SIZE, hover.x * TILE_SIZE, hover.y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255, 215, 0, 0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(hover.x * TILE_SIZE + 1, hover.y * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
    }
  }, [editor, assets, hover, selection, pasteArmed, clipboard]);

  if (!editor || !assets) return null;

  const validation = validate();

  const tileFromPointer = (event: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / (rect.width / editor!.width));
    const y = Math.floor((event.clientY - rect.top) / (rect.height / editor!.height));
    if (x < 0 || y < 0 || x >= editor!.width || y >= editor!.height) return null;
    return { x, y };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    const tile = tileFromPointer(event);
    if (!tile) return;
    const store = useEditorStore.getState();
    if (event.button === 2 || event.buttons === 2) {
      if (store.pasteArmed || store.selection) {
        store.cancelSelectTools();
        setSelectMode(false);
        return;
      }
    }
    if (selectMode) {
      dragSelecting.current = true;
      store.setSelection({ x0: tile.x, y0: tile.y, x1: tile.x, y1: tile.y });
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // pointer capture is best-effort
      }
      return;
    }
    if (store.pasteArmed && event.button !== 2 && event.buttons !== 2) {
      store.pasteAt(tile.x, tile.y);
      return;
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // pointer capture is best-effort (synthetic/stale pointers may reject it)
    }
    if (event.button === 2 || event.buttons === 2) {
      paint(tile.x, tile.y, true);
      painting.current = true;
      return;
    }
    paint(tile.x, tile.y, false);
    painting.current = true;
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const tile = tileFromPointer(event);
    setHover(tile);
    if (selectMode && dragSelecting.current && tile) {
      const current = useEditorStore.getState().selection;
      if (current) setSelection({ ...current, x1: tile.x, y1: tile.y });
      return;
    }
    if (painting.current && tile && event.buttons !== 2) paint(tile.x, tile.y, false);
  };

  const stopPainting = () => {
    painting.current = false;
    dragSelecting.current = false;
  };

  const loadSelected = (value: string) => {
    if (value === 'new') {
      openNew();
      return;
    }
    if (value.startsWith('official:')) {
      const id = value.slice('official:'.length);
      const map = [...mapList, ...campaignList].find((candidate) => candidate.id === id) as SkirmishMap | undefined;
      if (map) openOfficial(map);
      return;
    }
    if (value.startsWith('user:')) {
      const raw = localStorage.getItem(USER_MAPS_KEY);
      if (!raw) return;
      const states = JSON.parse(raw) as Array<Parameters<typeof openUser>[0]>;
      const found = states.find((state) => state.mapId === value);
      if (found) openUser(found);
      return;
    }
    if (value.startsWith('cloud:')) {
      const entry = cloudMaps.find((candidate) => candidate.id === value);
      if (entry?.map) openCloud(entry.map, { mine: entry.mine, visibility: entry.visibility });
    }
  };

  const save = () => {
    if (readOnly) return;
    const state = normalizedSave();
    const id = saveUserMap(state);
    useEditorStore.setState({ editor: { ...state, mapId: id } });
    setSavedNote(lang === 'ru' ? 'Сохранено ✓' : 'Saved ✓');
    setTimeout(() => setSavedNote(''), 1600);
  };

  const cloneMap = () => {
    const state = normalizedSave();
    const clone: typeof state = {
      ...state,
      mapId: 'new',
      name: `${state.name}${lang === 'ru' ? ' (копия)' : ' (copy)'}`,
    };
    const id = saveUserMap(clone);
    useEditorStore.setState({ editor: { ...clone, mapId: id } });
    setSavedNote(lang === 'ru' ? 'Склонировано ✓' : 'Cloned ✓');
    setTimeout(() => setSavedNote(''), 1600);
  };

  const download = () => {
    const json = exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(editor.name || 'map').replace(/[^\w\-]+/g, '_')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const play = () => {
    if (isCloud) {
      // the cloud map is already in the store — play it without cloning
      useGameStore.getState().openSetup(editor.mapId);
      return;
    }
    const state = normalizedSave();
    const id = saveUserMap(state);
    useGameStore.getState().openSetup(id);
  };

  const factions = ['blue', 'red', 'green', 'black', 'yellow', 'violet'];
  const isAdmin = user?.role === 'admin';
  const isCloud = editor.mapId.startsWith('cloud:');
  const cloudEditable = !isCloud || Boolean(editor.cloudMine) || isAdmin;
  const readOnly = (editor.mapId.startsWith('official:') && !isAdmin) || (isCloud && !cloudEditable);
  const activeCloud = isCloud ? cloudMaps.find((entry) => entry.id === editor.mapId) : undefined;

  return (
    <main className="menuShell wide editorShell">
      <div className="panel editorPanelAll">
        <div className="editorTopRow">
          <select className="fieldInput selectInput" value={editor.mapId} onChange={(event) => loadSelected(event.target.value)}>
            <option value="new">{tr(lang, 'newMap')}</option>
            <optgroup label="— Skirmish —">
              {mapList.map((map) => <option key={map.id} value={`official:${map.id}`}>{map.name}</option>)}
            </optgroup>
            <optgroup label="— Campaign —">
              {campaignList.map((map) => <option key={map.id} value={`official:${map.id}`}>{map.name}</option>)}
            </optgroup>
            {cloudMaps.length > 0 && (
              <optgroup label={lang === 'ru' ? '— Облачные —' : '— Cloud —'}>
                {cloudMaps.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                    {entry.mine && entry.status === 'pending' ? (lang === 'ru' ? ' · на проверке' : ' · pending') : ''}
                    {entry.mine && entry.status === 'rejected' ? (lang === 'ru' ? ` · отклонена: ${entry.reviewNote ?? ''}` : ` · rejected: ${entry.reviewNote ?? ''}`) : ''}
                    {entry.mine ? '' : ` · ${entry.visibility}`}
                  </option>
                ))}
              </optgroup>
            )}
            {isCloud && !activeCloud && (
              <option value={editor.mapId}>{editor.name} ({editor.cloudVisibility ?? 'private'})</option>
            )}
            {userStates.length > 0 && (
              <optgroup label="— User —">
                {userStates.map((state) => <option key={state.mapId} value={state.mapId}>{state.name}</option>)}
              </optgroup>
            )}
          </select>
          <input className="fieldInput nameInput" value={editor.name} maxLength={24} onChange={(event) => setName(event.target.value)} placeholder={tr(lang, 'mapName')} />
          <input className="fieldInput sizeInput" type="number" min={5} max={50} value={editor.width} onChange={(event) => resize(Number(event.target.value), editor.height)} />
          <span className="dim">×</span>
          <input className="fieldInput sizeInput" type="number" min={5} max={50} value={editor.height} onChange={(event) => resize(editor.width, Number(event.target.value))} />
          {editor.mapId.startsWith('user:') && (
            <button
              className="menuButton compact secondary"
              onClick={() => {
                deleteUserMap(editor.mapId);
                openNew();
              }}
            >
              <IconCancel size={11} />
            </button>
          )}
        </div>

        <div className="editorSticky">
          <div className="colorPicker">
            {factions.map((color, faction) => (
              <button
                key={color}
                className={`colorBrush${editor.selectedFaction === faction ? ' selected' : ''}`}
                style={{ background: ['#0064C6', '#A10070', '#009937', '#002B4B', '#D4A800', '#6A3FA0'][faction] }}
                title={`P${faction + 1}`}
                onClick={() => setFaction(faction)}
              />
            ))}
          </div>
          <div className="tilePalette">
            {EDITOR_PALETTE.map((group) => (
              <div key={group.id} className="paletteGroup">
                {group.tiles.map((tile) => (
                  <TileBrush
                    key={tile}
                    tile={tile}
                    assets={assets}
                    faction={editor.selectedFaction}
                    selected={editor.brushMode === 'tile' && editor.selectedTile === tile}
                    onSelect={() => selectTile(tile)}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="unitPalette">
            {UNIT_LABELS[lang].map((label, type) => (
              <UnitBrush
                key={type}
                type={type}
                label={label}
                assets={assets}
                faction={editor.selectedFaction}
                selected={editor.brushMode === 'unit' && editor.selectedUnitType === type}
                onSelect={() => selectUnit(type)}
              />
            ))}
          </div>
        </div>

        <div ref={scrollRef} className="editorScroll">
          <canvas
            ref={canvasRef}
            className="editorCanvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={stopPainting}
            onPointerLeave={() => { stopPainting(); setHover(null); }}
            onContextMenu={(event) => event.preventDefault()}
          />
        </div>

        <div className="editorFooter">
          {editor.mapId.startsWith('official:') && !isAdmin && (
            <span className="editorStatus bad" title="">
              {lang === 'ru' ? 'официальная карта — редактирование только для админа; клонируй свою копию' : 'official map — admin-editable only; clone your own copy'}
            </span>
          )}
          {isCloud && !cloudEditable && (
            <span className="editorStatus bad">
              {lang === 'ru' ? 'чужая приватная карта — только просмотр (клон в мои карты доступен)' : "someone else's private map — view only (clone is available)"}
            </span>
          )}
          <button className="menuButton compact" onClick={() => { openNew(); }}>{tr(lang, 'create')}</button>
          {!isCloud && (
            <>
              <button
                className="menuButton compact"
                disabled={undoDepth === 0}
                title={lang === 'ru' ? 'Отменить (Ctrl+Z)' : 'Undo (Ctrl+Z)'}
                onClick={() => undo()}
              >↶</button>
              <button
                className="menuButton compact"
                disabled={redoDepth === 0}
                title={lang === 'ru' ? 'Вернуть (Ctrl+Y / Ctrl+Shift+Z)' : 'Redo (Ctrl+Y / Ctrl+Shift+Z)'}
                onClick={() => redo()}
              >↷</button>
              <button
                className={`menuButton compact${editor.brushSize === 2 ? ' toggledOn' : ''}`}
                disabled={readOnly}
                title={lang === 'ru' ? 'Кисть 2×2 (тайлы)' : '2×2 brush (tiles)'}
                onClick={() => setBrushSize(editor.brushSize === 2 ? 1 : 2)}
              >2×2</button>
              <button
                className={`menuButton compact${selectMode ? ' toggledOn' : ''}`}
                disabled={readOnly}
                title={lang === 'ru' ? 'Выделить область (потом Ctrl+C)' : 'Select area (then Ctrl+C)'}
                onClick={() => { setSelectMode((v) => !v); cancelSelectTools(); }}
              >□</button>
              <button
                className="menuButton compact"
                disabled={readOnly || !selection}
                title={lang === 'ru' ? 'Копировать выделенное (Ctrl+C)' : 'Copy selection (Ctrl+C)'}
                onClick={() => {
                  const size = copySelection();
                  if (size) setCopiedFlash(`${size.w}×${size.h}`);
                  setTimeout(() => setCopiedFlash(''), 1500);
                }}
              >⧉→</button>
              <button
                className={`menuButton compact${pasteArmed ? ' toggledOn' : ''}`}
                disabled={readOnly || !clipboard}
                title={clipboard
                  ? (pasteArmed
                    ? (lang === 'ru' ? `Вставка включена — кликни по полю (${clipboard.w}×${clipboard.h}), Esc — отмена` : `Paste armed — click the field (${clipboard.w}×${clipboard.h}), Esc to cancel`)
                    : (lang === 'ru' ? `Вставить ${clipboard.w}×${clipboard.h} (Ctrl+V), затем кликни по полю` : `Paste ${clipboard.w}×${clipboard.h} (Ctrl+V), then click the field`))
                  : (lang === 'ru' ? 'Сначала скопируй область' : 'Copy an area first')}
                onClick={() => armPaste()}
              >⧉←</button>
              {copiedFlash && <span className="dim">{copiedFlash}</span>}
              <button className="menuButton compact" onClick={save} disabled={readOnly || (!dirty && editor.mapId !== 'new')}>{tr(lang, 'save')}</button>
            </>
          )}
          <button className="menuButton compact" onClick={cloneMap} title={lang === 'ru' ? 'Клонировать в мои карты' : 'Clone into my maps'}>⧉</button>
          {serverAuth && user && (
            <button
              className="menuButton compact"
              onClick={saveCloud}
              disabled={!cloudEditable || !validation.playable}
              title={isCloud
                ? (lang === 'ru' ? 'Обновить эту облачную карту' : 'Update this cloud map')
                : (lang === 'ru' ? 'Сохранить в облако (приватной)' : 'Save to cloud (private)')}
            >☁</button>
          )}
          <button className="menuButton compact" onClick={play} disabled={!validation.playable} title={validation.playable ? '' : validation.issues.join(', ')}>{tr(lang, 'start')} ▶</button>
          <button className="menuButton compact secondary" onClick={download}>↓ JSON</button>
          {savedNote && <span className="savedNote">{savedNote}</span>}
          {cloudNote && <span className="savedNote">{cloudNote}</span>}
          <span className={`editorStatus${validation.playable ? ' ok' : ' bad'}`}>
            {validation.playable
              ? (lang === 'ru' ? `Готово к игре · ${validation.castleFactions.length} фракции` : `Playable · ${validation.castleFactions.length} factions`)
              : (lang === 'ru' ? 'Нужно ≥2 фракции с замками и королями' : 'Need ≥2 factions with castles and kings')}
          </span>
          <button className="menuButton compact secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
        </div>
      </div>
    </main>
  );
}

interface TileBrushProps {
  tile: number;
  assets: AssetManager;
  faction: number;
  selected: boolean;
  onSelect: () => void;
}

function TileBrush({ tile, assets, faction, selected, onSelect }: TileBrushProps) {
  const resolved = tile === 100 ? 100 + faction * 2 : tile === 101 ? 101 + faction * 2 : tile;
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    drawEditorTile(ctx, assets, resolved, 0, 0);
  }, [assets, resolved]);
  const title = tile === 100 ? 'village' : tile === 101 ? 'castle' : `tile ${tile}`;
  return (
    <button className={`tileBrush${selected ? ' selected' : ''}`} title={title} onClick={onSelect}>
      <canvas ref={ref} />
    </button>
  );
}

interface UnitBrushProps {
  type: number;
  label: string;
  assets: AssetManager;
  faction: number;
  selected: boolean;
  onSelect: () => void;
}

function UnitBrush({ type, label, assets, faction, selected, onSelect }: UnitBrushProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    const sheet = assets.unitImages.get(assets.getFactionName(faction));
    if (sheet) ctx.drawImage(sheet, type * TILE_SIZE, 0, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
  }, [assets, faction, type]);
  return (
    <button className={`unitBrush${selected ? ' selected' : ''}`} title={label} onClick={onSelect}>
      <canvas ref={ref} />
    </button>
  );
}
