import type { MapUnit, PathPreview, RuntimeUnit, SkirmishMap } from '@trs/shared';
import { TILE_SIZE } from '@trs/shared';
import type { AssetManager } from './AssetManager';

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export class CanvasRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private cssWidth = 1;
  private cssHeight = 1;
  private animationTick = 0;
  private hitEffects: Array<{ x: number; y: number; frame: number; kind: 'hit' | 'spark' }> = [];
  private floatTexts: Array<{ x: number; y: number; text: string; life: number }> = [];
  private background: { mode: 'sea' | 'snow' | 'color' | 'image'; color: string; image?: HTMLImageElement; overlay?: string; overlayAlpha?: number } = { mode: 'sea', color: '#090a08' };
  readonly camera: Camera = { x: 0, y: 0, zoom: 2 };
  cursor = { x: 0, y: 0, visible: true };
  attackCursor: { x: number; y: number } | null = null;
  levelLabel: 'Lv' | 'Ур' = 'Lv';

  constructor(private readonly assets: AssetManager) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'gameCanvas';
    this.canvas.tabIndex = 0;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available.');
    this.ctx = ctx;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const nextDpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const nextWidth = Math.max(1, rect.width);
    const nextHeight = Math.max(1, rect.height);
    if (nextDpr === this.dpr && nextWidth === this.cssWidth && nextHeight === this.cssHeight) return;
    this.dpr = nextDpr;
    this.cssWidth = nextWidth;
    this.cssHeight = nextHeight;
    this.canvas.width = Math.floor(this.cssWidth * this.dpr);
    this.canvas.height = Math.floor(this.cssHeight * this.dpr);
    this.ctx.imageSmoothingEnabled = false;
  }

  fitMap(map: SkirmishMap): void {
    const scaleX = this.cssWidth / (map.width * TILE_SIZE);
    const scaleY = this.cssHeight / (map.height * TILE_SIZE);
    this.camera.zoom = Math.max(1.25, Math.min(4, Math.floor(Math.min(scaleX, scaleY) * 2) / 2));
    this.centerOn(map, Math.floor(map.width / 2), Math.floor(map.height / 2));
  }

  centerOn(map: SkirmishMap, tileX: number, tileY: number): void {
    this.cursor.x = Math.max(0, Math.min(map.width - 1, tileX));
    this.cursor.y = Math.max(0, Math.min(map.height - 1, tileY));
    const worldX = this.cursor.x * TILE_SIZE + TILE_SIZE / 2;
    const worldY = this.cursor.y * TILE_SIZE + TILE_SIZE / 2;
    this.camera.x = this.cssWidth / (2 * this.camera.zoom) - worldX;
    this.camera.y = this.cssHeight / (2 * this.camera.zoom) - worldY;
    this.clampCamera(map);
  }

  clampToMap(map: SkirmishMap): void {
    this.clampCamera(map);
  }

  moveCursor(map: SkirmishMap, dx: number, dy: number): void {
    this.centerOn(map, this.cursor.x + dx, this.cursor.y + dy);
  }

  panBy(map: SkirmishMap, dx: number, dy: number): void {
    this.camera.x += dx / this.camera.zoom;
    this.camera.y += dy / this.camera.zoom;
    this.clampCamera(map);
  }

  changeZoom(map: SkirmishMap, delta: number): void {
    this.camera.zoom = Math.max(1, Math.min(6, this.camera.zoom + delta));
    this.centerOn(map, this.cursor.x, this.cursor.y);
  }

  setBackground(background: { mode: 'sea' | 'snow' | 'color' | 'image'; color: string; image?: HTMLImageElement; overlay?: string; overlayAlpha?: number }): void {
    this.background = background;
  }

  addHitEffect(x: number, y: number, kind: 'hit' | 'spark' = 'hit'): void {
    this.hitEffects.push({ x, y, frame: 0, kind });
  }

  addFloatText(x: number, y: number, text: string): void {
    this.floatTexts.push({ x: x * TILE_SIZE + TILE_SIZE / 2, y: y * TILE_SIZE + 8, text, life: 42 });
  }

  renderMenuBackdrop(): void {
    this.beginFrame();
    const splash = this.assets.uiImages.get('splash');
    const logo = this.assets.uiImages.get('logo');

    if (splash) this.drawCoverImage(splash, 0, 0, this.cssWidth, this.cssHeight);
    this.ctx.fillStyle = 'rgba(8, 10, 8, 0.58)';
    this.ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    if (logo) {
      const width = Math.min(this.cssWidth * 0.78, 420);
      const height = (logo.height / logo.width) * width;
      this.ctx.drawImage(logo, (this.cssWidth - width) / 2, Math.max(22, this.cssHeight * 0.07), width, height);
    }
  }

  renderMap(map: SkirmishMap, units: RuntimeUnit[], preview: PathPreview | null, graves: Array<{ x: number; y: number; turnsLeft: number }> = [], attackCells: boolean[][] = [], inspect: { move: boolean[][]; attack: boolean[][] } | null = null): void {
    this.beginFrame();
    this.animationTick += 1;

    this.ctx.save();
    this.ctx.scale(this.camera.zoom, this.camera.zoom);
    this.ctx.translate(Math.round(this.camera.x), Math.round(this.camera.y));

    this.drawMapTiles(map);
    this.drawGraves(graves);
    if (inspect) this.drawInspectOverlay(inspect);
    if (preview) this.drawMovementPreview(preview);
    this.drawAttackCells(attackCells);
    this.drawPath(preview);
    this.drawUnits(units);
    this.drawEffects();
    this.drawCursor(preview);

    this.ctx.restore();
  }

  private drawInspectOverlay(inspect: { move: boolean[][]; attack: boolean[][] }): void {
    for (let x = 0; x < inspect.attack.length; x += 1) {
      for (let y = 0; y < inspect.attack[x].length; y += 1) {
        if (!inspect.attack[x][y]) continue;
        this.ctx.fillStyle = 'rgba(255, 220, 80, 0.16)';
        this.ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      }
    }
    for (let x = 0; x < inspect.move.length; x += 1) {
      for (let y = 0; y < inspect.move[x].length; y += 1) {
        if (!inspect.move[x][y]) continue;
        this.ctx.fillStyle = 'rgba(255, 220, 80, 0.34)';
        this.ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      }
    }
  }

  updateUnitMovement(unit: RuntimeUnit): boolean {
    if (!unit.moving || unit.moveTargetIndex >= unit.movePath.length) {
      unit.moving = false;
      return false;
    }

    const target = unit.movePath[unit.moveTargetIndex];
    const tx = target.x * TILE_SIZE;
    const ty = target.y * TILE_SIZE;
    const dx = tx - unit.pixelX;
    const dy = ty - unit.pixelY;
    const distance = Math.hypot(dx, dy);

    if (this.animationTick % 4 === 0) {
      unit.smoke.push({ x: unit.pixelX + 6, y: unit.pixelY + 16, frame: 0, life: 16 });
    }

    if (distance <= 3) {
      unit.pixelX = tx;
      unit.pixelY = ty;
      unit.x = target.x;
      unit.y = target.y;
      unit.moveTargetIndex += 1;
    } else {
      unit.pixelX += Math.round((dx / distance) * 3);
      unit.pixelY += Math.round((dy / distance) * 3);
    }

    if (unit.moveTargetIndex >= unit.movePath.length) {
      unit.moving = false;
      unit.moved = true;
      unit.selected = false;
      return false;
    }

    return true;
  }

  pointerToTile(map: SkirmishMap, clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const worldX = (clientX - rect.left - 1) / this.camera.zoom - this.camera.x;
    const worldY = (clientY - rect.top - 1) / this.camera.zoom - this.camera.y;
    const x = Math.floor(worldX / TILE_SIZE);
    const y = Math.floor(worldY / TILE_SIZE);

    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
    return { x, y };
  }

  private beginFrame(): void {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.drawBackground();
  }

  private drawBackground(): void {
    if (this.background.mode === 'color') {
      this.ctx.fillStyle = this.background.color;
      this.ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      return;
    }
    if (this.background.mode === 'snow') {
      // flat snow field (dominant snow colour of tile 17) with a subtle
      // 24px checker so the area beyond the map reads as plain snow
      this.ctx.fillStyle = '#f4f4e6';
      this.ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      this.ctx.fillStyle = 'rgba(120, 140, 200, 0.06)';
      for (let y = 0; y < this.cssHeight; y += 24) {
        for (let x = ((y / 24) % 2) * 24; x < this.cssWidth; x += 48) {
          this.ctx.fillRect(x, y, 24, 24);
        }
      }
      return;
    }
    const image = this.background.mode === 'image' ? this.background.image : this.assets.tiles.get(0);
    if (!image) {
      this.ctx.fillStyle = this.background.color;
      this.ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      return;
    }
    for (let y = 0; y < this.cssHeight; y += image.height) {
      for (let x = 0; x < this.cssWidth; x += image.width) this.ctx.drawImage(image, x, y);
    }
    if (this.background.overlay && this.background.overlayAlpha) {
      this.ctx.fillStyle = this.background.overlay;
      this.ctx.globalAlpha = Math.min(1, Math.max(0, this.background.overlayAlpha));
      this.ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      this.ctx.globalAlpha = 1;
    }
  }

  private drawMapTiles(map: SkirmishMap): void {
    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        const tile = map.tiles[y * map.width + x];
        const animated = tile === 1 ? (Math.floor(this.animationTick / 30) % 2 === 0 ? this.assets.tiles.get(1) : this.assets.tileFrames2.get(1)) : null;
        const image = animated ?? this.assets.tiles.get(tile);
        const px = x * TILE_SIZE;
        const py = y * TILE_SIZE;

        if (image) {
          this.ctx.drawImage(image, px, py);
        } else if (this.drawBuildingTile(tile, px, py)) {
          // Building tile was drawn from the consolidated sheets.
        } else {
          this.ctx.fillStyle = '#41513c';
          this.ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
        }

        const below = y + 1 < map.height ? map.tiles[(y + 1) * map.width + x] : -1;
        const belowType = below >= 0 ? this.assets.tileset.tiles[below]?.terrainType : -1;
        if (belowType === 9) {
          const overlay = this.assets.tiles.get(28);
          if (overlay) this.ctx.drawImage(overlay, px, py);
        }
      }
    }
  }

  private drawBuildingTile(rawTile: number, px: number, py: number): boolean {
    // legacy snapshots may still carry original AE2 building ids (38 neutral
    // castle, 39..46 faction villages/castles); normalize so the question-mark
    // placeholder art is never rendered
    const tile = rawTile === 38 ? 99 : rawTile >= 39 && rawTile <= 46 ? 100 + (rawTile - 39) : rawTile;
    if (tile === 99) {
      const image = this.assets.uiImages.get('castle1');
      if (image) {
        this.ctx.drawImage(image, px, py, TILE_SIZE, TILE_SIZE);
        // neutral castles carry the tower top just like owned ones
        if (py >= TILE_SIZE) {
          const top = this.assets.uiImages.get('castletop');
          if (top) this.ctx.drawImage(top, px, py - TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
        return true;
      }
    }

    if (tile >= 100 && tile < 112) {
      const owner = Math.floor((tile - 100) / 2);
      const isCastle = tile % 2 === 1;
      const key = isCastle ? `castle${owner + 2}` : `willage${owner + 3}`;
      const image = this.assets.uiImages.get(key);
      if (!image) return false;
      this.ctx.drawImage(image, px, py, TILE_SIZE, TILE_SIZE);
      if (isCastle && py >= TILE_SIZE) {
        const top = this.assets.uiImages.get('castletop');
        if (top) this.ctx.drawImage(top, px, py - TILE_SIZE, TILE_SIZE, TILE_SIZE);
      }
      return true;
    }

    if (tile >= 120 && tile < 126) {
      const image = this.assets.tiles.get(36);
      if (image) {
        this.ctx.drawImage(image, px, py, TILE_SIZE, TILE_SIZE);
        return true;
      }
    }

    if (tile === 36) {
      const image = this.assets.uiImages.get('willage1');
      if (image) {
        this.ctx.drawImage(image, px, py, TILE_SIZE, TILE_SIZE);
        return true;
      }
    }

    if (tile === 37) {
      const image = this.assets.uiImages.get('willage2');
      if (image) {
        this.ctx.drawImage(image, px, py, TILE_SIZE, TILE_SIZE);
        return true;
      }
    }


    if (tile >= 31 && tile <= 35) {
      const key = `build${tile - 30}`;
      const image = this.assets.uiImages.get(key);
      if (image) {
        this.ctx.drawImage(image, px, py, TILE_SIZE, TILE_SIZE);
        return true;
      }
    }

    return false;
  }

  private drawMovementPreview(preview: PathPreview): void {
    const alpha = this.assets.uiImages.get('alpha');

    for (let x = 0; x < preview.reachable.length; x += 1) {
      for (let y = 0; y < preview.reachable[x].length; y += 1) {
        if (!preview.reachable[x][y]) continue;
        if (alpha) {
          this.ctx.globalAlpha = preview.path.length === 0 ? 0.45 : 1;
          this.ctx.drawImage(alpha, 0, 0, 24, 24, x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          this.ctx.globalAlpha = 1;
        } else {
          this.ctx.fillStyle = 'rgba(255, 80, 180, 0.24)';
          this.ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
      }
    }
  }

  private drawAttackCells(cells: boolean[][]): void {
    const alpha = this.assets.uiImages.get('alpha');
    for (let x = 0; x < cells.length; x += 1) {
      for (let y = 0; y < cells[x].length; y += 1) {
        if (!cells[x][y]) continue;
        if (alpha) {
          const frameWidth = alpha.width / 2;
          this.ctx.globalAlpha = 0.7;
          this.ctx.drawImage(alpha, frameWidth, 0, frameWidth, alpha.height, x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          this.ctx.globalAlpha = 1;
        } else {
          this.ctx.fillStyle = 'rgba(255, 210, 40, 0.26)';
          this.ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
      }
    }
  }

  private drawUnits(units: RuntimeUnit[]): void {
    const ordered = [...units].sort((a, b) => a.pixelY - b.pixelY || a.pixelX - b.pixelX);

    for (const unit of ordered) {
      const faction = this.assets.getFactionName(unit.faction);
      const image = this.assets.unitImages.get(faction);

      this.drawSmoke(unit);

      if (!image) {
        this.drawUnitFallback(unit);
        continue;
      }

      const frame = unit.finished || unit.moving ? 0 : Math.floor(this.animationTick / 18) % 2;
      const sx = unit.type * TILE_SIZE;
      const sy = frame * TILE_SIZE;

      this.ctx.save();
      if (unit.finished) this.ctx.filter = 'grayscale(1) brightness(0.72)';
      if (unit.selected) {
        this.ctx.shadowColor = '#fff2bd';
        this.ctx.shadowBlur = 8;
      }
      const drawX = Math.round(unit.pixelX);
      const drawY = Math.round(unit.pixelY);
      this.ctx.drawImage(image, sx, sy, TILE_SIZE, TILE_SIZE, drawX, drawY, TILE_SIZE, TILE_SIZE);
      this.drawLevelBadge(unit, drawX, drawY);
      this.drawHealthText(unit, drawX, drawY + TILE_SIZE + 1);
      this.drawStatusIcons(unit, drawX, drawY + TILE_SIZE - 7);
      this.ctx.restore();
    }
  }

  private drawGraves(graves: Array<{ x: number; y: number; turnsLeft: number }>): void {
    const graveImage = this.assets.uiImages.get('tombstone');
    for (const grave of graves) {
      const px = grave.x * TILE_SIZE;
      const py = grave.y * TILE_SIZE;
      if (graveImage) {
        this.ctx.drawImage(graveImage, 0, 0, graveImage.width, graveImage.height, px, py + TILE_SIZE - graveImage.height, graveImage.width, graveImage.height);
      } else {
        this.ctx.fillStyle = '#9b9b9b';
        this.ctx.fillRect(px + 8, py + 7, 8, 13);
      }
    }
  }

  private drawHealthText(unit: RuntimeUnit, x: number, y: number): void {
    const text = String(Math.max(0, Math.round(unit.hp)));
    this.ctx.font = '8px ui-monospace, Consolas, monospace';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = '#170b08';
    this.ctx.fillStyle = unit.hp > 50 ? '#f6ead4' : unit.hp > 25 ? '#ffd85a' : '#ff6868';
    this.ctx.strokeText(text, x + TILE_SIZE / 2, y);
    this.ctx.fillText(text, x + TILE_SIZE / 2, y);
    this.ctx.textAlign = 'left';
  }

  private drawLevelBadge(unit: RuntimeUnit, x: number, y: number): void {
    if (unit.level <= 1) return;
    const text = `${this.levelLabel}${unit.level}`;
    this.ctx.font = 'bold 7px ui-monospace, Consolas, monospace';
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'bottom';
    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = '#000';
    this.ctx.fillStyle = '#ffd700';
    this.ctx.strokeText(text, x + 1, y - 1);
    this.ctx.fillText(text, x + 1, y - 1);
  }

  private drawStatusIcons(unit: RuntimeUnit, x: number, y: number): void {
    const image = this.assets.uiImages.get('status');
    if (!image) return;
    let offset = 0;
    if (unit.poisonTurns > 0) {
      this.ctx.drawImage(image, 0, 0, 7, 9, x + 1 + offset, y, 7, 9);
      offset += 8;
    }
    if (unit.buffTurns > 0) this.ctx.drawImage(image, 7, 0, 7, 9, x + 1 + offset, y, 7, 9);
  }

  private drawSmoke(unit: RuntimeUnit): void {
    const smokeImage = this.assets.uiImages.get('b_smoke');
    for (const puff of unit.smoke) {
      if (smokeImage) {
        const frame = Math.min(3, Math.floor(puff.frame));
        this.ctx.globalAlpha = Math.max(0, puff.life / 16);
        this.ctx.drawImage(smokeImage, frame * 13, 0, 13, 10, Math.round(puff.x), Math.round(puff.y), 13, 10);
        this.ctx.globalAlpha = 1;
      }
      puff.frame += 0.25;
      puff.life -= 1;
    }
    unit.smoke = unit.smoke.filter((puff) => puff.life > 0);
  }

  private drawUnitFallback(unit: MapUnit): void {
    this.ctx.fillStyle = ['#5aa7ef', '#df3b72', '#5dba3e', '#232323'][unit.faction] ?? '#ffffff';
    this.ctx.fillRect(unit.x * TILE_SIZE + 7, unit.y * TILE_SIZE + 5, 10, 15);
    this.ctx.fillStyle = '#f4f4e6';
    this.ctx.fillRect(unit.x * TILE_SIZE + 9, unit.y * TILE_SIZE + 3, 6, 5);
    if ('hp' in unit) this.drawHealthText(unit as RuntimeUnit, unit.x * TILE_SIZE, unit.y * TILE_SIZE + TILE_SIZE + 1);
  }

  private drawEffects(): void {
    const redspark = this.assets.uiImages.get('redspark');
    const spark = this.assets.uiImages.get('spark');
    for (const effect of this.hitEffects) {
      const frame = Math.floor(effect.frame);
      const image = effect.kind === 'spark' ? spark : redspark;
      if (image) {
        const frameWidth = image.width / 6;
        this.ctx.drawImage(image, frame * frameWidth, 0, frameWidth, image.height, effect.x * TILE_SIZE + 2, effect.y * TILE_SIZE + 2, frameWidth, image.height);
      }
      effect.frame += effect.kind === 'hit' ? 0.1 : 0.18;
    }
    this.hitEffects = this.hitEffects.filter((effect) => effect.frame < 6);

    this.ctx.font = '10px ui-monospace, Consolas, monospace';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    for (const item of this.floatTexts) {
      const alpha = Math.max(0, item.life / 42);
      this.ctx.globalAlpha = alpha;
      this.ctx.lineWidth = 2;
      this.ctx.strokeStyle = '#111';
      this.ctx.fillStyle = '#68ff78';
      this.ctx.strokeText(item.text, item.x, item.y - (42 - item.life) * 0.35);
      this.ctx.fillText(item.text, item.x, item.y - (42 - item.life) * 0.35);
      this.ctx.globalAlpha = 1;
      item.life -= 1;
    }
    this.floatTexts = this.floatTexts.filter((item) => item.life > 0);
    this.ctx.textAlign = 'left';
  }

  private drawPath(preview: PathPreview | null): void {
    if (!preview || preview.path.length < 2) return;

    this.ctx.lineJoin = 'round';
    this.ctx.lineCap = 'round';
    this.ctx.strokeStyle = '#5C0828';
    this.ctx.lineWidth = Math.max(6, 6 / this.camera.zoom);
    this.ctx.beginPath();
    preview.path.forEach((point, index) => {
      const x = point.x * TILE_SIZE + TILE_SIZE / 2;
      const y = point.y * TILE_SIZE + TILE_SIZE / 2;
      if (index === 0) this.ctx.moveTo(x, y);
      else this.ctx.lineTo(x, y);
    });
    this.ctx.stroke();

    this.ctx.strokeStyle = '#E10052';
    this.ctx.lineWidth = Math.max(4, 4 / this.camera.zoom);
    this.ctx.beginPath();
    preview.path.forEach((point, index) => {
      const x = point.x * TILE_SIZE + TILE_SIZE / 2;
      const y = point.y * TILE_SIZE + TILE_SIZE / 2;
      if (index === 0) this.ctx.moveTo(x, y);
      else this.ctx.lineTo(x, y);
    });
    this.ctx.stroke();

    const end = preview.end;
    const endImage = this.assets.uiImages.get('cur_pth_end');
    if (end && endImage) this.ctx.drawImage(endImage, end.x * TILE_SIZE - 1, end.y * TILE_SIZE - 1);
  }

  private drawCursor(preview: PathPreview | null): void {
    if (!this.cursor.visible) return;

    const attack = this.attackCursor;
    if (attack) {
      const attackImage = this.assets.uiImages.get('cur_atk_trgt');
      if (attackImage) {
        const frameHeight = attackImage.height / 3;
        const frame = Math.floor(this.animationTick / 12) % 3;
        this.ctx.drawImage(attackImage, 0, frame * frameHeight, attackImage.width, frameHeight, attack.x * TILE_SIZE + TILE_SIZE / 2 - attackImage.width / 2, attack.y * TILE_SIZE + TILE_SIZE / 2 - frameHeight / 2, attackImage.width, frameHeight);
        return;
      }
    }

    const idleImage = this.assets.uiImages.get('cur_iddle');
    const x = this.cursor.x * TILE_SIZE - 1;
    const y = this.cursor.y * TILE_SIZE - 1;

    if (idleImage) {
      const frameHeight = idleImage.height / 2;
      const frame = Math.floor(this.animationTick / 18) % 2;
      this.ctx.drawImage(idleImage, 0, frame * frameHeight, idleImage.width, frameHeight, x, y, idleImage.width, frameHeight);
      if (preview?.end) {
        const endImage = this.assets.uiImages.get('cur_pth_end');
        if (endImage) this.ctx.drawImage(endImage, preview.end.x * TILE_SIZE - 1, preview.end.y * TILE_SIZE - 1);
      }
      return;
    }

    this.ctx.strokeStyle = '#f7e66b';
    this.ctx.lineWidth = 2 / this.camera.zoom;
    this.ctx.strokeRect(x, y, TILE_SIZE + 2, TILE_SIZE + 2);
  }

  private drawCoverImage(image: HTMLImageElement, x: number, y: number, width: number, height: number): void {
    const scale = Math.max(width / image.width, height / image.height);
    const sw = width / scale;
    const sh = height / scale;
    const sx = (image.width - sw) / 2;
    const sy = (image.height - sh) / 2;
    this.ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height);
  }

  private clampCamera(map: SkirmishMap): void {
    const worldWidth = map.width * TILE_SIZE;
    const worldHeight = map.height * TILE_SIZE;
    const viewWidth = this.cssWidth / this.camera.zoom;
    const viewHeight = this.cssHeight / this.camera.zoom;

    if (worldWidth <= viewWidth) {
      this.camera.x = (viewWidth - worldWidth) / 2;
    } else {
      this.camera.x = Math.min(0, Math.max(viewWidth - worldWidth, this.camera.x));
    }

    if (worldHeight <= viewHeight) {
      this.camera.y = (viewHeight - worldHeight) / 2;
    } else {
      this.camera.y = Math.min(0, Math.max(viewHeight - worldHeight, this.camera.y));
    }
  }
}
