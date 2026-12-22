export async function POST(request: Request) {
  const configuredUrl = process.env.DUEBACK_URL?.trim();
  const duebackUrl = (
    configuredUrl ||
    (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '')
  ).replace(/\/+$/, '');
  const secret = process.env.DUEBACK_SECRET;

  if (!duebackUrl) {
    return Response.json(
      { ok: false, error: 'DUEBACK_URL is not configured.' },
      { status: 500 }
    );
  }
  if (!secret) {
    return Response.json(
      { ok: false, error: 'DUEBACK_SECRET is not configured in .env.local.' },
      { status: 500 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return Response.json({ ok: false, error: 'Body must be a JSON object.' }, { status: 400 });
  }

  const { orderId, amount } = body as Record<string, unknown>;
  if (typeof orderId !== 'string' || !orderId.trim()) {
    return Response.json({ ok: false, error: 'orderId is required.' }, { status: 400 });
  }
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return Response.json({ ok: false, error: 'amount must be a positive number.' }, { status: 400 });
  }

  try {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${secret}`,
    };

    const refundRes = await fetch(`${duebackUrl}/api/v1/refunds`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        orderId: orderId.trim(),
        amount,
        status: 'initiated',
      }),
    });

    if (!refundRes.ok) {
      return Response.json(
        { ok: false, error: `Dueback refunds endpoint returned ${refundRes.status}` },
        { status: 502 }
      );
    }

    const refundData = (await refundRes.json()) as { token?: string; embedUrl?: string };
    if (refundData.token) {
      return Response.json({
        ok: true,
        token: refundData.token,
        baseUrl: duebackUrl,
        embedUrl: refundData.embedUrl,
      });
    }

    const sessionRes = await fetch(`${duebackUrl}/api/v1/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ orderId: orderId.trim() }),
    });

    if (!sessionRes.ok) {
      return Response.json(
        { ok: false, error: `Dueback sessions endpoint returned ${sessionRes.status}` },
        { status: 502 }
      );
    }

    const sessionData = (await sessionRes.json()) as { token?: string; embedUrl?: string };
    if (!sessionData.token) {
      return Response.json(
        { ok: false, error: 'Dueback did not return a session token.' },
        { status: 502 }
      );
    }

    return Response.json({
      ok: true,
      token: sessionData.token,
      baseUrl: duebackUrl,
      embedUrl: sessionData.embedUrl,
    });
  } catch {
    return Response.json(
      { ok: false, error: 'Dueback server is unreachable.' },
      { status: 200 }
    );
  }
}
