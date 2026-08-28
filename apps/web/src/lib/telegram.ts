// Shared Telegram verification helpers (widget hash + Mini App initData).
// Both use HMAC-SHA256 with different key derivation:
//   widget  : key = HMAC(bot_token, "WebAppData")
//   miniapp : key = SHA256(bot_token)  (per Telegram Bot API docs)

const encoder = new TextEncoder();

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return new Uint8Array(signature);
}

async function sha256(message: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(message));
  return new Uint8Array(digest);
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(clean.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
}

function parseDataCheckString(entries: Array<[string, string]>): string {
  return entries
    .filter(([key]) => key !== 'hash' && key !== 'signature')
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');
}

/** Verify Login Widget payload (data_check_string + hash). */
export async function verifyTelegramWidget(
  params: URLSearchParams,
  botToken: string,
  maxAgeSeconds = 86400,
): Promise<TelegramUser | null> {
  const hash = params.get('hash');
  if (!hash) return null;
  const entries = [...params.entries()];
  const dataCheckString = parseDataCheckString(entries);
  const secretKey = await hmacSha256(encoder.encode('WebAppData'), botToken);
  const computed = await hmacSha256(secretKey, dataCheckString);
  if (bytesToHex(computed) !== hash.toLowerCase()) return null;

  const userRaw = params.get('user');
  const authDate = Number(params.get('auth_date') ?? 0);
  if (!userRaw || !authDate) return null;
  if (Date.now() / 1000 - authDate > maxAgeSeconds) return null;
  try {
    const user = JSON.parse(userRaw) as TelegramUser;
    if (typeof user.id !== 'number') return null;
    return { ...user, auth_date: authDate };
  } catch {
    return null;
  }
}

/** Verify Mini App initData (different key derivation than the widget). */
export async function verifyTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86400,
): Promise<{ user: TelegramUser; startParam: string | null } | null> {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  const dataCheckString = parseDataCheckString([...params.entries()]);
  const secretKey = await sha256(botToken);
  const computed = await hmacSha256(secretKey, dataCheckString);
  if (bytesToHex(computed) !== hash.toLowerCase()) return null;

  const userRaw = params.get('user');
  const authDate = Number(params.get('auth_date') ?? 0);
  if (!userRaw || !authDate) return null;
  if (Date.now() / 1000 - authDate > maxAgeSeconds) return null;
  try {
    const user = JSON.parse(userRaw) as TelegramUser;
    if (typeof user.id !== 'number') return null;
    return { user: { ...user, auth_date: authDate }, startParam: params.get('start_param') };
  } catch {
    return null;
  }
}

export function telegramBotConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

/**
 * Master switch for ALL Telegram auth (widget login, registration, account
 * linking, TMA initData login). Reads the admin-managed site setting;
 * defaults to on when the bot token is configured.
 */
export async function telegramAuthEnabled(): Promise<boolean> {
  if (!telegramBotConfigured()) return false;
  try {
    const { getSiteSetting } = await import('@/lib/site-settings');
    return await getSiteSetting<boolean>('telegramAuth', true);
  } catch {
    return true;
  }
}

export function telegramBotUsername(): string {
  return process.env.TELEGRAM_BOT_USERNAME ?? '';
}
