import type { FactionName, SkirmishMap, SpriteMeta, TilesetData, UnitData } from '@trs/shared';
import { ALL_FACTION_NAMES, CAMPAIGN_MAP_IDS, SKIRMISH_MAP_IDS, UNIT_NAMES } from '@trs/shared';
import { parseAemMap, parseJsonMap, parseSpriteMeta, parseTileset, parseUnitData } from '@trs/engine';

export class AssetManager {
  readonly tiles = new Map<number, HTMLImageElement>();
  readonly tileFrames2 = new Map<number, HTMLImageElement>();
  readonly smallTiles = new Map<number, HTMLImageElement>();
  readonly unitImages = new Map<string, HTMLImageElement>();
  readonly uiImages = new Map<string, HTMLImageElement>();
  readonly spriteMeta = new Map<string, SpriteMeta>();
  readonly unitData = new Map<string, UnitData>();
  readonly maps = new Map<string, SkirmishMap>();
  tileset: TilesetData = { types: [], tiles: [] };

  async loadAll(): Promise<void> {
    await Promise.all([
      this.loadTiles(),
      this.loadUnits(),
      this.loadUiImages(),
      this.loadSpriteMetadata(),
      this.loadUnitData(),
      this.loadTileset(),
      this.loadMaps(),
    ]);
  }

  getMapList(): SkirmishMap[] {
    return SKIRMISH_MAP_IDS.map((id) => this.maps.get(id)).filter((map): map is SkirmishMap => Boolean(map));
  }

  getCampaignMapList(): SkirmishMap[] {
    return CAMPAIGN_MAP_IDS.map((id) => this.maps.get(id)).filter((map): map is SkirmishMap => Boolean(map));
  }

  getFactionName(index: number): FactionName {
    return ALL_FACTION_NAMES[Math.max(0, Math.min(ALL_FACTION_NAMES.length - 1, index))];
  }

  async loadImage(path: string): Promise<HTMLImageElement> {
    const image = new Image();
    image.decoding = 'async';
    image.src = path;
    // decode() can hang forever on a wedged cached response (PWA SW race);
    // bound it so loadAll can never stall the loading screen
    const decoded = image.decode();
    decoded.catch(() => {});
    await Promise.race([
      decoded,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`image decode timeout: ${path}`)), 10000)),
    ]);
    return image;
  }

  async tryLoadImage(path: string): Promise<HTMLImageElement | null> {
    try {
      return await this.loadImage(path);
    } catch {
      return null;
    }
  }

  private async loadText(path: string): Promise<string> {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Failed to load ${path}`);
    return response.text();
  }

  private async tryLoadText(path: string): Promise<string | null> {
    try {
      return await this.loadText(path);
    } catch {
      return null;
    }
  }

  private async loadBuffer(path: string): Promise<ArrayBuffer> {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Failed to load ${path}`);
    return response.arrayBuffer();
  }

  private async tryLoadBuffer(path: string): Promise<ArrayBuffer | null> {
    try {
      return await this.loadBuffer(path);
    } catch {
      return null;
    }
  }

  private async loadTiles(): Promise<void> {
    const full = Array.from({ length: 48 }, (_, id) =>
      this.tryLoadImage(`/assets/images/tiles/full/tiles0_${id.toString().padStart(2, '0')}.png`).then((image) => {
        if (!image) return;
        this.tiles.set(id, image);
      }),
    );
    this.tryLoadImage('/assets/images/tiles/full/tiles0_01-2.png').then((image) => {
      if (image) this.tileFrames2.set(1, image);
    });
    const small = Array.from({ length: 30 }, (_, id) =>
      this.tryLoadImage(`/assets/images/tiles/small/stiles0_${id.toString().padStart(2, '0')}.png`).then((image) => {
        if (!image) return;
        this.smallTiles.set(id, image);
      }),
    );
    await Promise.all([...full, ...small]);
  }

  private async loadUnits(): Promise<void> {
    await Promise.all(
      ALL_FACTION_NAMES.map((faction) =>
        this.tryLoadImage(`/assets/images/units/${faction}.png`).then((image) => {
          if (!image) return;
          this.unitImages.set(faction, image);
        }),
      ),
    );
  }

  private async loadUiImages(): Promise<void> {
    const images: [string, string][] = [
      ['logo', '/assets/images/branding/logo.png'],
      ['splash', '/assets/images/branding/splash.png'],
      ['gameover', '/assets/images/branding/gameover.png'],
      ['menu_icons', '/assets/images/ui/icons/menu_icons.png'],
      ['cur_iddle', '/assets/images/ui/cursor/cur_iddle.png'],
      ['cur_atk_trgt', '/assets/images/ui/cursor/cur_atk_trgt.png'],
      ['cur_pth_end', '/assets/images/ui/cursor/cur_pth_end.png'],
      ['hud_icons', '/assets/images/ui/icons/hud_icons.png'],
      ['levelup', '/assets/images/ui/icons/levelup.png'],
      ['status', '/assets/images/ui/icons/status.png'],
      ['alpha', '/assets/images/effects/alpha.png'],
      ['alpha_grid', '/assets/images/effects/alpha_grid.png'],
      ['b_smoke', '/assets/images/effects/b_smoke.png'],
      ['redspark', '/assets/images/effects/redspark.png'],
      ['spark', '/assets/images/effects/spark.png'],
      ['tombstone', '/assets/images/effects/tombstone.png'],
    ];

    const buildingImages: [string, string][] = [
      ['build1', '/assets/images/tiles/build1.png'],
      ['build2', '/assets/images/tiles/build2.png'],
      ['build3', '/assets/images/tiles/build3.png'],
      ['build4', '/assets/images/tiles/build4.png'],
      ['build5', '/assets/images/tiles/build5.png'],
      ['castletop', '/assets/images/tiles/castletop.png'],
      ['castle1', '/assets/images/tiles/castle1.png'],
      ['castle2', '/assets/images/tiles/castle2.png'],
      ['castle3', '/assets/images/tiles/castle3.png'],
      ['castle4', '/assets/images/tiles/castle4.png'],
      ['castle5', '/assets/images/tiles/castle5.png'],
      ['castle6', '/assets/images/tiles/castle6.png'],
      ['castle7', '/assets/images/tiles/castle7.png'],
      ['willage1', '/assets/images/tiles/willage1.png'],
      ['willage2', '/assets/images/tiles/willage2.png'],
      ['willage3', '/assets/images/tiles/willage3.png'],
      ['willage4', '/assets/images/tiles/willage4.png'],
      ['willage5', '/assets/images/tiles/willage5.png'],
      ['willage6', '/assets/images/tiles/willage6.png'],
      ['willage7', '/assets/images/tiles/willage7.png'],
      ['willage8', '/assets/images/tiles/willage8.png'],
    ];

    await Promise.all(
      [...images, ...buildingImages].map(([key, path]) =>
        this.tryLoadImage(path).then((image) => {
          if (!image) return;
          this.uiImages.set(key, image);
        }),
      ),
    );
  }

  private async loadSpriteMetadata(): Promise<void> {
    const names = [
      'tiles0',
      'stiles0',
      'cursor',
      'menu_icons',
      'unit_icons',
      ...UNIT_NAMES.filter((name) => name !== 'crystall'),
    ];

    await Promise.all(
      names.map(async (name) => {
        const text = await this.tryLoadText(`/assets/metadata/sprites/${name}.sprite`);
        if (!text) return;
        this.spriteMeta.set(name, parseSpriteMeta(name, text));
      }),
    );
  }

  private async loadUnitData(): Promise<void> {
    await Promise.all(
      UNIT_NAMES.map(async (name) => {
        const text = await this.loadText(`/assets/metadata/units/${name}.unit`);
        this.unitData.set(name, parseUnitData(name, text));
      }),
    );
  }

  private async loadTileset(): Promise<void> {
    this.tileset = parseTileset(await this.loadText('/assets/metadata/tiles/tiles0.prop'));
  }

  private async loadMaps(): Promise<void> {
    const loadFromDir = async (dir: string, ids: string[]) => {
      await Promise.all(
        ids.map(async (id) => {
          const aemBytes = await this.tryLoadBuffer(`/assets/maps/${dir}/${id}.aem`);
          if (aemBytes) {
            this.maps.set(id, parseAemMap(id, aemBytes));
            return;
          }
          const jsonText = await this.tryLoadText(`/assets/maps/${dir}/${id}.json`);
          if (jsonText) {
            const map = parseJsonMap(id, jsonText);
            if (map) this.maps.set(id, map);
          }
        }),
      );
    };
    await loadFromDir('skirmish', SKIRMISH_MAP_IDS);
    await loadFromDir('campaign', CAMPAIGN_MAP_IDS);
  }
}
