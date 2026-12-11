import { ZodError, type ZodType } from 'zod';
import { ConfigMissingError, ConflictError, NotFoundError } from './repos/types';

export function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function handleRouteError(err: unknown): Response {
  if (err instanceof HttpError) {
    return apiError(err.status, err.code, err.message);
  }
  if (err instanceof ConfigMissingError) {
    return apiError(503, err.code, err.message);
  }
  if (err instanceof ConflictError) {
    return apiError(409, err.code, err.message);
  }
  if (err instanceof NotFoundError) {
    return apiError(404, err.code, err.message);
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const path = first?.path?.length ? `${first.path.join('.')}: ` : '';
    return apiError(400, 'bad_request', `${path}${first?.message ?? 'Invalid request payload.'}`);
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  return apiError(500, 'internal_error', message);
}

export async function parseJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new HttpError(400, 'bad_request', 'Invalid JSON request body.');
  }
  return schema.parse(raw);
}

export function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS ?? 'http://localhost:3001';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function corsHeadersForRequest(request: Request): Record<string, string> {
  const allowed = getAllowedOrigins();
  const reqOrigin = request.headers.get('origin');
  const origin =
    reqOrigin && allowed.includes(reqOrigin)
      ? reqOrigin
      : allowed[0] ?? 'http://localhost:3001';

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-dueback-key, x-console-password',
    Vary: 'Origin',
  };
}

export function corsOptionsResponse(request: Request): Response {
  return new Response(null, {
    status: 204,
    headers: corsHeadersForRequest(request),
  });
}
