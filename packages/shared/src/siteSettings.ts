/**
 * Site-wide settings the admin configures (stored in the `site_settings`
 * key-value table, served publicly from /api/settings). Both the web client
 * and the admin API share these defaults/sanitizer.
 */

export type SiteVictoryMode = 'default' | 'kings' | 'castles' | 'both';

export interface LobbyDefaults {
  money: number;
  maxUnits: number;
  turnSeconds: number;
  autoTimer: boolean;
  victoryMode: SiteVictoryMode;
  victoryKills: number;
}

export interface LobbyLimits {
  moneyMin: number;
  moneyMax: number;
  maxUnitsMin: number;
  maxUnitsMax: number;
}

export interface SiteSettings {
  lobbyDefaults: LobbyDefaults;
  lobbyLimits: LobbyLimits;
  registrationOpen: boolean;
  /** Announcement shown in the main menu; empty = hidden. */
  motd: string;
  /** Bundled (official) map ids hidden from the setup/online pickers. */
  hiddenOfficialMaps: string[];
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  lobbyDefaults: { money: 1000, maxUnits: 20, turnSeconds: 120, autoTimer: false, victoryMode: 'default', victoryKills: 1 },
  lobbyLimits: { moneyMin: 100, moneyMax: 200000, maxUnitsMin: 5, maxUnitsMax: 200 },
  registrationOpen: true,
  motd: '',
  hiddenOfficialMaps: [],
};

const VICTORY_MODES: SiteVictoryMode[] = ['default', 'kings', 'castles', 'both'];
const TURN_SECONDS = [0, 60, 120, 180, 300];

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : NaN;
  if (Number.isNaN(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function pick<T extends string | number>(value: unknown, allowed: T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Merge untrusted input over the defaults, clamping everything to sane bounds. */
export function sanitizeSiteSettings(input: unknown): SiteSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const rawDefaults = (raw.lobbyDefaults && typeof raw.lobbyDefaults === 'object' ? raw.lobbyDefaults : {}) as Record<string, unknown>;
  const rawLimits = (raw.lobbyLimits && typeof raw.lobbyLimits === 'object' ? raw.lobbyLimits : {}) as Record<string, unknown>;

  const lobbyLimits: LobbyLimits = {
    moneyMin: clampInt(rawLimits.moneyMin, 0, 1_000_000, DEFAULT_SITE_SETTINGS.lobbyLimits.moneyMin),
    moneyMax: clampInt(rawLimits.moneyMax, 0, 1_000_000, DEFAULT_SITE_SETTINGS.lobbyLimits.moneyMax),
    maxUnitsMin: clampInt(rawLimits.maxUnitsMin, 1, 500, DEFAULT_SITE_SETTINGS.lobbyLimits.maxUnitsMin),
    maxUnitsMax: clampInt(rawLimits.maxUnitsMax, 1, 500, DEFAULT_SITE_SETTINGS.lobbyLimits.maxUnitsMax),
  };
  // keep min <= max
  if (lobbyLimits.moneyMin > lobbyLimits.moneyMax) lobbyLimits.moneyMin = lobbyLimits.moneyMax;
  if (lobbyLimits.maxUnitsMin > lobbyLimits.maxUnitsMax) lobbyLimits.maxUnitsMin = lobbyLimits.maxUnitsMax;

  const lobbyDefaults: LobbyDefaults = {
    money: clampInt(rawDefaults.money, lobbyLimits.moneyMin, lobbyLimits.moneyMax, DEFAULT_SITE_SETTINGS.lobbyDefaults.money),
    maxUnits: clampInt(rawDefaults.maxUnits, lobbyLimits.maxUnitsMin, lobbyLimits.maxUnitsMax, DEFAULT_SITE_SETTINGS.lobbyDefaults.maxUnits),
    turnSeconds: pick(rawDefaults.turnSeconds, TURN_SECONDS, DEFAULT_SITE_SETTINGS.lobbyDefaults.turnSeconds),
    autoTimer: typeof rawDefaults.autoTimer === 'boolean' ? rawDefaults.autoTimer : DEFAULT_SITE_SETTINGS.lobbyDefaults.autoTimer,
    victoryMode: pick(rawDefaults.victoryMode, VICTORY_MODES, DEFAULT_SITE_SETTINGS.lobbyDefaults.victoryMode),
    victoryKills: clampInt(rawDefaults.victoryKills, 0, 30, DEFAULT_SITE_SETTINGS.lobbyDefaults.victoryKills),
  };

  return {
    lobbyDefaults,
    lobbyLimits,
    registrationOpen: typeof raw.registrationOpen === 'boolean' ? raw.registrationOpen : DEFAULT_SITE_SETTINGS.registrationOpen,
    motd: typeof raw.motd === 'string' ? raw.motd.slice(0, 200) : DEFAULT_SITE_SETTINGS.motd,
    hiddenOfficialMaps: Array.isArray(raw.hiddenOfficialMaps)
      ? [...new Set(raw.hiddenOfficialMaps.filter((id): id is string => typeof id === 'string' && id.length <= 8))].slice(0, 64)
      : DEFAULT_SITE_SETTINGS.hiddenOfficialMaps,
  };
}
