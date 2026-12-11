import { confirmCustomerCreditProof, verifySessionToken } from '@/lib/server-refunds';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, message: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return Response.json({ ok: false, message: 'Body must be a JSON object.' }, { status: 400 });
  }

  const { token, input } = body as Record<string, unknown>;
  if (typeof token !== 'string' || !token) {
    return Response.json({ ok: false, message: 'Missing session token.' }, { status: 400 });
  }
  if (typeof input !== 'string') {
    return Response.json({ ok: false, message: 'Please paste your bank SMS or UTR.' }, { status: 400 });
  }

  const verification = await verifySessionToken(token);
  if (!verification.valid) {
    return Response.json({ ok: false, message: verification.reason }, { status: 401 });
  }

  const result = await confirmCustomerCreditProof(verification.orderId, input);
  return Response.json(
    {
      ok: result.ok,
      message: result.message,
      refund: result.refund ?? null,
    },
    { status: result.ok ? 200 : 400 }
  );
}
