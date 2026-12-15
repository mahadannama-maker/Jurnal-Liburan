import type { DbAdapter } from './dbAdapter.ts';

export interface ParentSessionPayload {
  role: 'parent';
  studentId: string;
  classId: string;
  fullName: string;
  sessionId: string;
  exp: number;
}

export interface AdminSessionPayload {
  role: 'admin';
  email: string;
  displayName: string;
  uid: string;
  exp: number;
}

export type SessionPayload = ParentSessionPayload | AdminSessionPayload;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newId(prefix: string): string {
  return `${prefix}_${randomHex(6)}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

let cachedAutoSecret: string | null = null;

export async function resolveSessionSecret(db: DbAdapter, envSecret?: string): Promise<string> {
  const trimmed = envSecret?.trim();
  if (trimmed && trimmed.length >= 16) return trimmed;
  if (cachedAutoSecret) return cachedAutoSecret;

  const existing = await db.get<{ passcode_hash: string }>(
    'SELECT passcode_hash FROM admin_auth_config WHERE id = ?',
    '__session_secret__',
  );
  if (existing?.passcode_hash) {
    cachedAutoSecret = existing.passcode_hash;
    return cachedAutoSecret;
  }

  const generated = randomHex(32);
  await db.run(
    `INSERT OR IGNORE INTO admin_auth_config (id, passcode_hash, passcode_salt, updated_at)
     VALUES (?, ?, ?, ?)`,
    '__session_secret__',
    generated,
    'hmac_key',
    new Date().toISOString(),
  );
  const stored = await db.get<{ passcode_hash: string }>(
    'SELECT passcode_hash FROM admin_auth_config WHERE id = ?',
    '__session_secret__',
  );
  cachedAutoSecret = stored?.passcode_hash || generated;
  return cachedAutoSecret;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function signSessionToken(payload: SessionPayload, secret: string): Promise<string> {
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(`${header}.${body}`));
  return `${header}.${body}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(token: string, secret: string): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = base64UrlToBytes(sig);
    const sigBuf = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuf).set(sigBytes);
    const valid = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      sigBuf,
      encoder.encode(`${header}.${body}`),
    );
    if (!valid) return null;

    const parsed = JSON.parse(decoder.decode(base64UrlToBytes(body))) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function hashPasscode(
  passcode: string,
  salt?: string,
): Promise<{ hash: string; salt: string }> {
  const actualSalt = salt || randomHex(16);
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(passcode),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(actualSalt),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  const hex = Array.from(new Uint8Array(derivedBits), (b) => b.toString(16).padStart(2, '0')).join('');
  return { hash: `pbkdf2$${hex}`, salt: actualSalt };
}

export async function verifyPasscode(
  passcode: string,
  expectedHash: string,
  salt: string,
): Promise<boolean> {
  if (!expectedHash.startsWith('pbkdf2$')) return false;
  const { hash } = await hashPasscode(passcode, salt);
  return timingSafeEqualStr(hash, expectedHash);
}

// ---------------------------------------------------------------------------
// FIREBASE ID TOKEN VERIFICATION VIA GOOGLE JWK + WEB CRYPTO (RS256)
// ---------------------------------------------------------------------------
interface GoogleJwk extends JsonWebKey {
  kid: string;
}

let cachedJwks: { keys: GoogleJwk[]; expiresAt: number } | null = null;

async function getGoogleFirebaseJwks(): Promise<GoogleJwk[]> {
  if (cachedJwks && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }
  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  );
  if (!res.ok) {
    throw new Error('Gagal mengambil kunci publik Firebase.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Number(match[1]) : 3600;
  const data = (await res.json()) as { keys?: GoogleJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, expiresAt: Date.now() + Math.max(60, maxAgeSec) * 1000 };
  return keys;
}

export async function verifyFirebaseIdTokenWeb(
  idToken: string,
  projectId: string,
): Promise<{ uid: string; email: string; email_verified: boolean; name?: string } | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  try {
    const header = JSON.parse(decoder.decode(base64UrlToBytes(headerB64))) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const jwks = await getGoogleFirebaseJwks();
    const jwk = jwks.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await globalThis.crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );

    const sigBytes = base64UrlToBytes(sigB64);
    const sigBuf = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuf).set(sigBytes);
    const valid = await globalThis.crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      sigBuf,
      encoder.encode(`${headerB64}.${payloadB64}`),
    );
    if (!valid) return null;

    const payload = JSON.parse(decoder.decode(base64UrlToBytes(payloadB64))) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat === 'number' && payload.iat > nowSec + 300) return null;

    return {
      uid: payload.sub,
      email: (payload.email || '').toLowerCase(),
      email_verified: Boolean(payload.email_verified),
      name: payload.name,
    };
  } catch {
    return null;
  }
}

export async function getAdminAuthStatus(
  db: DbAdapter,
  envAdminPasscode?: string,
): Promise<{ envConfigured: boolean; claimed: boolean }> {
  const envPass = envAdminPasscode?.trim() ?? '';
  if (envPass.length > 0) {
    return { envConfigured: true, claimed: true };
  }
  const row = await db.get<{ id: string }>('SELECT id FROM admin_auth_config WHERE id = ?', 'default');
  return { envConfigured: false, claimed: Boolean(row) };
}

export async function verifyAdminCredential(
  db: DbAdapter,
  token: string,
  sessionSecret: string,
  firebaseProjectId: string,
): Promise<AdminSessionPayload | null> {
  const hmacPayload = await verifySessionToken(token, sessionSecret);
  if (hmacPayload && hmacPayload.role === 'admin') {
    return hmacPayload;
  }

  const decoded = await verifyFirebaseIdTokenWeb(token, firebaseProjectId);
  if (!decoded || !decoded.email || !decoded.email_verified) return null;

  const profile = await db.get<{ id: string; email: string; display_name: string; is_active: number }>(
    'SELECT id, email, display_name, is_active FROM admin_profiles WHERE LOWER(email) = ?',
    decoded.email,
  );

  if (decoded.email === 'mahad.annama2627@gmail.com' || (profile && profile.is_active === 1)) {
    return {
      role: 'admin',
      email: decoded.email,
      displayName: profile?.display_name ?? decoded.name ?? 'Admin Ma’had',
      uid: decoded.uid,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    };
  }
  return null;
}
