import { createHmac, timingSafeEqual } from 'node:crypto';
import { verifyCreditProofAgainstRefund } from './dueback-engine';

export interface InMemoryRefund {
  id: string;
  orderId: string;
  amount: number;
  status: string;
  bankReference?: string;
  creditUtr?: string;
  creditNote?: string;
  cancelledAt: string;
  initiatedAt: string;
  referenceAddedAt?: string;
  creditConfirmedAt?: string;
  createdAt: string;
  updatedAt: string;
}

const globalForRefunds = globalThis as unknown as {
  __duebackRefunds?: Map<string, InMemoryRefund>;
};

const refundsMap = (globalForRefunds.__duebackRefunds ??= new Map<string, InMemoryRefund>());

export function upsertRefund(input: {
  orderId: string;
  amount: number;
  status: string;
  bankReference?: string;
}): { refund: InMemoryRefund; updated: boolean; totalInMemory: number } {
  const key = input.orderId.trim();
  const now = new Date().toISOString();
  const existing = refundsMap.get(key);

  const incomingRef =
    typeof input.bankReference === 'string' && input.bankReference.trim()
      ? input.bankReference.trim()
      : undefined;
  const cleanRef = incomingRef ?? existing?.bankReference;

  if (existing) {
    const updatedRecord: InMemoryRefund = {
      ...existing,
      amount: input.amount,
      status: input.status.trim(),
      bankReference: cleanRef,
      referenceAddedAt: cleanRef ? (existing.referenceAddedAt ?? now) : existing.referenceAddedAt,
      updatedAt: now,
    };
    refundsMap.set(key, updatedRecord);
    return { refund: updatedRecord, updated: true, totalInMemory: refundsMap.size };
  }

  const createdRecord: InMemoryRefund = {
    id: `RF-${Date.now()}`,
    orderId: key,
    amount: input.amount,
    status: input.status.trim(),
    bankReference: cleanRef,
    cancelledAt: now,
    initiatedAt: now,
    referenceAddedAt: cleanRef ? now : undefined,
    createdAt: now,
    updatedAt: now,
  };
  refundsMap.set(key, createdRecord);
  return { refund: createdRecord, updated: false, totalInMemory: refundsMap.size };
}

export function getRefundByOrderId(orderId: string): InMemoryRefund | undefined {
  return refundsMap.get(orderId.trim());
}

export function listAllRefunds(): InMemoryRefund[] {
  return Array.from(refundsMap.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

export function setSellerBankReference(
  orderId: string,
  bankReference: string
): { ok: true; refund: InMemoryRefund } | { ok: false; message: string } {
  const existing = refundsMap.get(orderId.trim());
  if (!existing) {
    return { ok: false, message: `Order ${orderId} not found.` };
  }
  const cleanRef = bankReference.trim();
  if (!cleanRef) {
    return { ok: false, message: 'Please enter a bank reference (UTR or RRN).' };
  }
  const now = new Date().toISOString();
  const updated: InMemoryRefund = {
    ...existing,
    bankReference: cleanRef,
    status: existing.creditConfirmedAt ? 'credit_confirmed' : 'claimed',
    referenceAddedAt: existing.referenceAddedAt ?? now,
    updatedAt: now,
  };
  refundsMap.set(existing.orderId, updated);
  return { ok: true, refund: updated };
}

export function confirmCustomerCreditProof(
  orderId: string,
  rawInput: string
): { ok: true; message: string; refund: InMemoryRefund } | { ok: false; message: string; refund?: InMemoryRefund } {
  const existing = refundsMap.get(orderId.trim());
  if (!existing) {
    return { ok: false, message: `Order ${orderId} not found.` };
  }

  const check = verifyCreditProofAgainstRefund({
    rawInput,
    sellerReference: existing.bankReference,
    expectedAmount: existing.amount,
  });

  if (!check.ok || !check.utr) {
    return {
      ok: false,
      message: check.message,
      refund: existing,
    };
  }

  const now = new Date().toISOString();
  const updated: InMemoryRefund = {
    ...existing,
    status: 'credit_confirmed',
    creditUtr: check.utr,
    creditNote: check.note,
    creditConfirmedAt: existing.creditConfirmedAt ?? now,
    updatedAt: now,
  };
  refundsMap.set(existing.orderId, updated);
  return {
    ok: true,
    message: check.message,
    refund: updated,
  };
}

function safeEqual(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyBearerAuth(request: Request): Response | null {
  const expectedSecret = process.env.DUEBACK_SECRET;
  if (!expectedSecret) {
    return Response.json({ error: 'Server secret is not configured.' }, { status: 500 });
  }
  const authHeader = request.headers.get('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !safeEqual(match[1].trim(), expectedSecret)) {
    return Response.json({ error: 'Unauthorized: invalid or missing Bearer token.' }, { status: 401 });
  }
  return null;
}

export function signSessionToken(orderId: string, ttlMinutes = 30): {
  token: string;
  expiresAt: string;
} {
  const secret = process.env.DUEBACK_SECRET;
  if (!secret) {
    throw new Error('DUEBACK_SECRET is not configured');
  }
  const exp = Date.now() + ttlMinutes * 60 * 1000;
  const payloadB64 = Buffer.from(JSON.stringify({ orderId: orderId.trim(), exp }), 'utf8').toString(
    'base64url'
  );
  const sig = createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifySessionToken(
  token: string
): { valid: true; orderId: string; exp: number } | { valid: false; reason: string } {
  const secret = process.env.DUEBACK_SECRET;
  if (!secret) return { valid: false, reason: 'Server secret not configured.' };

  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'Malformed token.' };

  const [payloadB64, providedSig] = parts;
  const expectedSig = createHmac('sha256', secret).update(payloadB64).digest('base64url');
  if (!safeEqual(providedSig, expectedSig)) {
    return { valid: false, reason: 'Invalid token signature.' };
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      orderId?: unknown;
      exp?: unknown;
    };
    if (typeof decoded.orderId !== 'string' || typeof decoded.exp !== 'number') {
      return { valid: false, reason: 'Invalid token payload.' };
    }
    if (Date.now() > decoded.exp) {
      return { valid: false, reason: 'Session link has expired (30-minute limit).' };
    }
    return { valid: true, orderId: decoded.orderId, exp: decoded.exp };
  } catch {
    return { valid: false, reason: 'Could not decode token.' };
  }
}
