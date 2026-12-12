import { createHash, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { WidgetJwtClaims } from '@/lib/api-types';
import { HttpError } from './http';
import {
  ConfigMissingError,
  DEFAULT_MARKETPLACE_ID,
  type MarketplaceRecord,
  type RepoBundle,
} from './repos';

export function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf8').digest();
  const hashB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

function extractApiKey(request: Request): string | null {
  const duebackKey = request.headers.get('x-dueback-key')?.trim();
  if (duebackKey) return duebackKey;

  const auth = request.headers.get('authorization')?.trim() ?? '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function getEnvApiKeys(): string[] {
  return [process.env.DEMO_API_KEY, process.env.DUEBACK_SECRET, process.env.REFUNDOS_SECRET]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
}

export async function authenticateMarketplace(
  request: Request,
  repos: RepoBundle
): Promise<MarketplaceRecord> {
  const providedKey = extractApiKey(request);
  if (!providedKey) {
    throw new HttpError(401, 'unauthorized', 'Missing x-dueback-key or Bearer credential.');
  }

  const found = await repos.marketplaces.findByApiKey(providedKey);
  if (found) {
    return found;
  }

  const envKeys = getEnvApiKeys();
  const matchesEnv = envKeys.some((k) => safeEqual(providedKey, k));
  if (matchesEnv) {
    const existingDefault = await repos.marketplaces.findById(DEFAULT_MARKETPLACE_ID);
    if (existingDefault) {
      return existingDefault;
    }
    return repos.marketplaces.upsert({
      id: DEFAULT_MARKETPLACE_ID,
      name: 'BazaarNorth.example',
      apiKey: providedKey,
      config: { clockOffsetHours: 0 },
    });
  }

  throw new HttpError(401, 'unauthorized', 'Invalid API key.');
}

export async function resolveDefaultMarketplace(
  repos: RepoBundle
): Promise<MarketplaceRecord> {
  for (const key of getEnvApiKeys()) {
    const byKey = await repos.marketplaces.findByApiKey(key);
    if (byKey) return byKey;
  }

  for (const candidateId of ['bazaarnorth', DEFAULT_MARKETPLACE_ID]) {
    const byId = await repos.marketplaces.findById(candidateId);
    if (byId) return byId;
  }

  const defaultKey = getEnvApiKeys()[0] ?? 'demo-dueback-key';
  return repos.marketplaces.upsert({
    id: DEFAULT_MARKETPLACE_ID,
    name: 'BazaarNorth.example',
    apiKey: defaultKey,
    config: { clockOffsetHours: 0 },
  });
}

export async function authenticateConsole(
  request: Request,
  repos: RepoBundle
): Promise<MarketplaceRecord> {
  const expectedPassword = process.env.DEMO_CONSOLE_PASSWORD?.trim();
  if (!expectedPassword) {
    if (process.env.NODE_ENV === 'production') {
      throw new ConfigMissingError('DEMO_CONSOLE_PASSWORD is required in production.');
    }
    throw new HttpError(401, 'unauthorized', 'Console password is not configured.');
  }

  const provided = request.headers.get('x-console-password')?.trim() ?? '';
  if (!provided || !safeEqual(provided, expectedPassword)) {
    throw new HttpError(401, 'unauthorized', 'Invalid or missing x-console-password.');
  }

  const url = new URL(request.url);
  const explicitId = url.searchParams.get('marketplaceId')?.trim();
  if (explicitId) {
    const existing = await repos.marketplaces.findById(explicitId);
    if (existing) return existing;
    const defaultKey = getEnvApiKeys()[0] ?? 'demo-dueback-key';
    return repos.marketplaces.upsert({
      id: explicitId,
      name: explicitId,
      apiKey: defaultKey,
      config: { clockOffsetHours: 0 },
    });
  }

  return resolveDefaultMarketplace(repos);
}

function getJwtSecretBytes(): Uint8Array {
  const secret = process.env.JWT_SECRET?.trim() || process.env.REFUNDOS_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new ConfigMissingError('JWT_SECRET is required in production.');
    }
    return new TextEncoder().encode('dueback-dev-only-jwt-secret');
  }
  return new TextEncoder().encode(secret);
}

export async function signWidgetToken(
  claims: Omit<WidgetJwtClaims, 'exp'>,
  now: Date = new Date(),
  ttlMinutes = 30
): Promise<{ token: string; expiresAt: string; exp: number }> {
  const expMs = now.getTime() + ttlMinutes * 60 * 1000;
  const exp = Math.floor(expMs / 1000);
  const secret = getJwtSecretBytes();

  const token = await new SignJWT({
    caseId: claims.caseId,
    customerId: claims.customerId,
    marketplaceId: claims.marketplaceId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(Math.floor(now.getTime() / 1000))
    .setExpirationTime(exp)
    .sign(secret);

  return {
    token,
    expiresAt: new Date(exp * 1000).toISOString(),
    exp,
  };
}

export async function verifyWidgetTokenFromValue(
  rawToken: string,
  expectedCaseId?: string
): Promise<WidgetJwtClaims> {
  const cleanToken = rawToken.trim();
  if (!cleanToken) {
    throw new HttpError(401, 'unauthorized', 'Missing widget JWT.');
  }

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(cleanToken, getJwtSecretBytes(), {
      algorithms: ['HS256'],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new HttpError(401, 'unauthorized', 'Invalid or expired widget JWT.');
  }

  const { caseId, customerId, marketplaceId, exp } = payload;
  if (
    typeof caseId !== 'string' ||
    !caseId ||
    typeof customerId !== 'string' ||
    !customerId ||
    typeof marketplaceId !== 'string' ||
    !marketplaceId ||
    typeof exp !== 'number'
  ) {
    throw new HttpError(401, 'unauthorized', 'Malformed widget JWT claims.');
  }

  if (expectedCaseId && caseId !== expectedCaseId) {
    throw new HttpError(403, 'forbidden', 'Widget token is not scoped to this case.');
  }

  return { caseId, customerId, marketplaceId, exp };
}

export async function verifyWidgetToken(
  request: Request,
  expectedCaseId?: string
): Promise<WidgetJwtClaims> {
  const auth = request.headers.get('authorization')?.trim() ?? '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const rawToken = match?.[1]?.trim();

  if (!rawToken) {
    throw new HttpError(401, 'unauthorized', 'Missing Bearer widget JWT.');
  }

  return verifyWidgetTokenFromValue(rawToken, expectedCaseId);
}
