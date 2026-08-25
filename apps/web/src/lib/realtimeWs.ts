/** Realtime WebSocket URL building, extracted from gameStore. */

export function realtimeWebSocketUrl(baseUrl: string, matchId: string, token: string): string {
  const url = new URL(baseUrl);
  if (url.protocol === 'https:') url.protocol = 'wss:';
  else if (url.protocol === 'http:') url.protocol = 'ws:';
  url.pathname = `${url.pathname.replace(/\/$/, '')}/ws/room/${encodeURIComponent(matchId)}`;
  url.search = '';
  url.searchParams.set('token', token);
  return url.toString();
}
