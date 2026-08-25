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

export const ABILITIES: Record<number, { ru: string; en: string; descRu: string; descEn: string }> = {
  0: { ru: 'Летающий', en: 'Flying', descRu: 'Может летать над землёй и водой, перелетать через врагов', descEn: 'Can fly over land and water, pass through enemies' },
  1: { ru: 'Парящий', en: 'Floating', descRu: 'Парит над землёй, но не над водой', descEn: 'Floats over land, but not water' },
  2: { ru: 'Умелый', en: 'Skilled', descRu: 'Может восстанавливать разрушенные деревни', descEn: 'Can repair ruined villages' },
  3: { ru: 'Захват', en: 'Capture', descRu: 'Захватывает нейтральные деревни', descEn: 'Captures neutral villages' },
  4: { ru: 'Отъявленный', en: 'Notorious', descRu: '+200 к стоимости выкупа после смерти, улучшает Захват до замков', descEn: '+200 buy cost per death, improves Capture for castles' },
  5: { ru: 'Меткий', en: 'Accurate', descRu: '+урон по летающим/парящим целям', descEn: 'Bonus damage vs flying/floating' },
  6: { ru: 'Призыв', en: 'Summon', descRu: 'Призывает скелета из ближайшего надгробия', descEn: 'Summons skeleton from nearest graveyard' },
  7: { ru: 'Лечение', en: 'Heal', descRu: 'Лечит союзника на 15 HP', descEn: 'Heals ally for 15 HP' },
  8: { ru: 'Святой', en: 'Holy', descRu: 'В конце хода баффает союзников в радиусе 2: +15 атака, +10 защита', descEn: 'End of turn buffs allies in 2 range: +15 atk, +10 def' },
  9: { ru: 'Неживой', en: 'Undead', descRu: 'Не оставляет надгробий, не учитывается в лимите юнитов', descEn: 'No graveyard, not counted in unit limit' },
  10: { ru: 'Ядовитый', en: 'Poisonous', descRu: 'Отравляет жертву: -1 шаг, -15 урон, -10 защита. В ход жертвы: 10 урона', descEn: 'Poisons victim: -1 step, -15 atk, -10 def. On victim turn: 10 damage' },
  11: { ru: 'Осадный', en: 'Siege', descRu: 'Может атаковать нейтральные/вражеские деревни', descEn: 'Can attack neutral/enemy villages' },
  12: { ru: 'Сын воды', en: 'Son of Water', descRu: 'Вода не ограничивает шаги, +15 защиты на воде, +10 атаки с воды (+5 если враг тоже на воде)', descEn: 'Water doesn\'t limit steps, +15 def on water, +10 atk from water (+5 if enemy also on water)' },
  13: { ru: 'Сын леса', en: 'Son of Forest', descRu: 'Сбегает после атаки (на 4 шага)', descEn: 'Flees after attack (4 steps)' },
  14: { ru: 'Сын гор', en: 'Son of Mountain', descRu: '+15 защиты на союзных зданиях/холмах, +20 на замках/горах', descEn: '+15 def on ally buildings/hills, +20 on castles/mountains' },
  15: { ru: 'Сын неба', en: 'Son of Sky', descRu: '30% шанс избежать урона от атаки и контратаки', descEn: '30% chance to avoid damage from attack and counter' },
  16: { ru: 'Сын света', en: 'Son of Light', descRu: '+20 урона по нежити', descEn: '+20 damage vs undead' },
  17: { ru: 'Истощение', en: 'Weaken', descRu: 'Враги рядом: -2 шага, -10 урон и защита', descEn: 'Nearby enemies: -2 steps, -10 atk and def' },
  18: { ru: 'Особенный', en: 'Special', descRu: 'Не может атаковать или защищаться', descEn: 'Cannot attack or defend' },
  19: { ru: 'Стационарный огонь', en: 'Stationary fire', descRu: 'Не может атаковать после перемещения', descEn: 'Cannot attack after moving' },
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
