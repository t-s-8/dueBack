import { listAllRefunds, setSellerBankReference } from '@/lib/server-refunds';

export async function GET() {
  return Response.json(
    { ok: true, refunds: await listAllRefunds() },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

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

  const { orderId, bankReference } = body as Record<string, unknown>;
  if (typeof orderId !== 'string' || !orderId.trim()) {
    return Response.json({ ok: false, message: 'orderId is required.' }, { status: 400 });
  }
  if (typeof bankReference !== 'string' || !bankReference.trim()) {
    return Response.json({ ok: false, message: 'Please enter a bank reference (UTR or RRN).' }, { status: 400 });
  }

  const result = await setSellerBankReference(orderId, bankReference);
  if (!result.ok) {
    return Response.json({ ok: false, message: result.message }, { status: 404 });
  }

  return Response.json({ ok: true, refund: result.refund });
}
