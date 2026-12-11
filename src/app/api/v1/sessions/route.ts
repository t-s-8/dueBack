import { signSessionToken, verifyBearerAuth } from '@/lib/server-refunds';

export async function POST(request: Request) {
  const authError = verifyBearerAuth(request);
  if (authError) return authError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return Response.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  const { orderId } = body as Record<string, unknown>;
  if (typeof orderId !== 'string' || !orderId.trim()) {
    return Response.json({ error: 'orderId must be a non-empty string.' }, { status: 400 });
  }

  const { token, expiresAt } = signSessionToken(orderId, 30);

  return Response.json(
    {
      ok: true,
      orderId: orderId.trim(),
      token,
      expiresAt,
      embedUrl: `/embed?token=${encodeURIComponent(token)}`,
    },
    { status: 201 }
  );
}
