import type { FactionName } from './types';

export const TILE_SIZE = 24;

export const UNIT_NAMES = [
  'soldier',
  'archer',
  'lizard',
  'wizard',
  'wisp',
  'spider',
  'golem',
  'catapult',
  'wyvern',
  'king',
  'skeleton',
  'crystall',
] as const;

export const FACTION_NAMES: FactionName[] = ['blue', 'red', 'green', 'black'];
export const ALL_FACTION_NAMES: FactionName[] = ['blue', 'red', 'green', 'black', 'yellow', 'violet'];
export const SKIRMISH_MAX_PLAYERS = 6;

export const SKIRMISH_MAP_IDS = [
  's0',
  's1',
  's2',
  's3',
  's4',
  's5',
  's6',
  's7',
  's8',
  's9',
  's10',
  's11',
  's12',
];

export const CAMPAIGN_MAP_IDS = [
  'm0',
  'm1',
  'm2',
  'm3',
  'm4',
  'm5',
  'm6',
  'm7',
];

/**
 * Ability descriptions keyed by the ORIGINAL property bits (Unit.java:
 * "HasProperty N" sets bit N; only 0-9 exist in the shipped .unit files).
 */
export const ABILITIES: Record<number, { ru: string; en: string; descRu: string; descEn: string }> = {
  0: { ru: 'Летающий', en: 'Flying', descRu: 'Любая клетка стоит 1 шаг (кроме клеток с врагами)', descEn: 'Every tile costs 1 step (enemy tiles still block)' },
  1: { ru: 'Земноводный', en: 'Amphibian', descRu: 'Вода стоит 1 шаг; +10 атака при атаке с воды, +15 защита стоя на воде', descEn: 'Water costs 1 step; +10 attack from water, +15 defence on water' },
  3: { ru: 'Захват', en: 'Capture', descRu: 'Захватывает деревни и руины', descEn: 'Captures villages and ruins' },
  4: { ru: 'Король', en: 'King', descRu: 'Захватывает замки; выкуп после смерти дорожает на 200 (до 1000)', descEn: 'Captures castles; rebuy price grows by 200 per death (up to 1000)' },
  5: { ru: 'Возвышение', en: 'Raise', descRu: 'Поднимает скелета из соседней могилы', descEn: 'Raises a skeleton from an adjacent grave' },
  6: { ru: 'Меткий', en: 'Archer', descRu: '+15 атаки по летающим целям', descEn: '+15 attack against flying targets' },
  7: { ru: 'Ядовитый', en: 'Poisonous', descRu: 'Отравляет жертву: −10 атака и −10 защита до начала хода отравителя', descEn: 'Poisons the victim: −10 attack and −10 defence until the poisoner\'s turn' },
  8: { ru: 'Святой', en: 'Holy', descRu: 'Завершив действие, даёт союзникам в радиусе 2: +10 атаки', descEn: 'On finishing an action, grants allies within 2: +10 attack' },
  9: { ru: 'Стационарный огонь', en: 'Stationary fire', descRu: 'Не может атаковать после перемещения', descEn: 'Cannot attack after moving' },
};

export const SKIRMISH_NAMES = [
  'Icy Paths',
  'The Crossing',
  'Frozen Fields',
  'Crossroads',
  'Solitude',
  'Peak Island',
  'Waterways',
  'Liberty Port',
  'Winterstorm',
  'Morningstar',
  'The Crucible',
  'Shadowlands',
  'Move Lab',
];

export const CAMPAIGN_NAMES = [
  'Borderlands',
  'Hammerfall',
  'Onslaught',
  'Aerie',
  'Rift',
  'Crossing',
  'Under Siege',
  'Last Stand',
];
