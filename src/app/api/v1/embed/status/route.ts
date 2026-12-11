import { getRefundByOrderId, verifySessionToken } from '@/lib/server-refunds';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token') ?? '';
  if (!token) {
    return Response.json({ ok: false, reason: 'Missing session token.' }, { status: 400 });
  }

  const verification = await verifySessionToken(token);
  if (!verification.valid) {
    return Response.json({ ok: false, reason: verification.reason }, { status: 401 });
  }

  const refund = (await getRefundByOrderId(verification.orderId)) ?? null;
  return Response.json(
    { ok: true, orderId: verification.orderId, refund },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
