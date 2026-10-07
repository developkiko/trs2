// HMAC-SHA256 signed tokens issued by the web app (/api/realtime/token).
// Format: base64url(payloadJson) + "." + base64url(hmac)

const encoder = new TextEncoder();

function b64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(text: string): Uint8Array {
  const normalized = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(secret: string, payload: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return new Uint8Array(signature);
}

export interface TokenPayload {
  uid: string;
  name: string;
  role: string;
  exp: number;
  /** chat-banned until this epoch ms (optional claim minted by the web) */
  cb?: number;
}

export async function verifyToken(token: string, secret: string): Promise<TokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadPart, signaturePart] = parts;
  const expected = await hmac(secret, payloadPart);
  const received = b64urlDecode(signaturePart);
  if (expected.length !== received.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected[i] ^ received[i];
  if (diff !== 0) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadPart))) as TokenPayload;
    if (typeof payload.exp === 'number' && payload.exp < Date.now() / 1000) return null;
    if (!payload.uid || !payload.name) return null;
    return payload;
  } catch {
    return null;
  }
}

export { b64urlEncode, hmac };
