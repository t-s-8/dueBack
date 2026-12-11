import { upsertRefund, verifyBearerAuth } from '@/lib/server-refunds';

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

  const { orderId, amount, status, bankReference } = body as Record<string, unknown>;

  if (typeof orderId !== 'string' || !orderId.trim()) {
    return Response.json({ error: 'orderId must be a non-empty string.' }, { status: 400 });
  }
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return Response.json({ error: 'amount must be a positive number.' }, { status: 400 });
  }
  if (typeof status !== 'string' || !status.trim()) {
    return Response.json({ error: 'status must be a non-empty string.' }, { status: 400 });
  }

  const result = upsertRefund({
    orderId,
    amount,
    status,
    bankReference: typeof bankReference === 'string' ? bankReference : undefined,
  });

  return Response.json(
    {
      ok: true,
      updated: result.updated,
      refund: result.refund,
      totalInMemory: result.totalInMemory,
    },
    { status: result.updated ? 200 : 201 }
  );
}
