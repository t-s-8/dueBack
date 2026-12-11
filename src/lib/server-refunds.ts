import { createHmac, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { jwtVerify } from 'jose';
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
  timeline?: Array<{ step: string; actor: string; at: string }>;
}

const MARKETPLACE_ID = 'shopkart';
const CUSTOMER_ID = 'cust-demo';
const SELLER_ID = 'shopkart';

const globalForRefunds = globalThis as unknown as {
  __duebackRefunds?: Map<string, InMemoryRefund>;
  __duebackSupabaseWarned?: boolean;
};

const refundsMap = (globalForRefunds.__duebackRefunds ??= new Map<string, InMemoryRefund>());

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key) {
    if (!globalForRefunds.__duebackSupabaseWarned) {
      globalForRefunds.__duebackSupabaseWarned = true;
      console.warn(
        '[dueback] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing; falling back to in-memory store.'
      );
    }
    return null;
  }

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function buildTimeline(r: InMemoryRefund) {
  const steps: Array<{ step: string; actor: string; at: string }> = [
    { step: 'cancelled', actor: 'shopkart', at: r.cancelledAt },
    { step: 'refund_initiated', actor: 'shopkart', at: r.initiatedAt },
  ];
  if (r.referenceAddedAt) {
    steps.push({ step: 'reference_added', actor: 'seller', at: r.referenceAddedAt });
  }
  if (r.creditConfirmedAt) {
    steps.push({ step: 'credit_confirmed', actor: 'customer', at: r.creditConfirmedAt });
  }
  return steps;
}

async function appendCaseEvent(
  sb: SupabaseClient,
  caseId: string,
  actor: 'shopkart' | 'seller' | 'customer',
  action: string,
  detail: Record<string, unknown>,
  ts: string
) {
  const id = `evt_${caseId}_${action}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const { error } = await sb.from('case_events').insert({
    id,
    case_id: caseId,
    marketplace_id: MARKETPLACE_ID,
    ts,
    actor,
    action,
    detail,
  });
  if (error) {
    console.warn(`[dueback] Failed to insert case_event (${action}):`, error.message);
  }
}

export async function getStorageHealth(): Promise<{
  mode: 'supabase' | 'memory';
  status: 'supabase: connected' | 'memory fallback';
}> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return { mode: 'memory', status: 'memory fallback' };
  }
  const { error } = await sb.from('marketplaces').select('id').limit(1);
  if (error) {
    console.warn('[dueback] Supabase health check failed; using memory fallback:', error.message);
    return { mode: 'memory', status: 'memory fallback' };
  }
  return { mode: 'supabase', status: 'supabase: connected' };
}

export async function upsertRefund(input: {
  orderId: string;
  amount: number;
  status: string;
  bankReference?: string;
}): Promise<{ refund: InMemoryRefund; updated: boolean; totalInMemory: number }> {
  const key = input.orderId.trim();
  const now = new Date().toISOString();
  const incomingRef =
    typeof input.bankReference === 'string' && input.bankReference.trim()
      ? input.bankReference.trim()
      : undefined;

  const sb = getSupabaseAdmin();
  if (!sb) {
    const existing = refundsMap.get(key);
    const cleanRef = incomingRef ?? existing?.bankReference;
    if (existing) {
      const updatedRecord: InMemoryRefund = {
        ...existing,
        amount: input.amount,
        status: existing.creditConfirmedAt
          ? 'resolved'
          : cleanRef
            ? 'awaiting_credit'
            : 'opened',
        bankReference: cleanRef,
        referenceAddedAt: cleanRef ? (existing.referenceAddedAt ?? now) : existing.referenceAddedAt,
        updatedAt: now,
      };
      updatedRecord.timeline = buildTimeline(updatedRecord);
      refundsMap.set(key, updatedRecord);
      return { refund: updatedRecord, updated: true, totalInMemory: refundsMap.size };
    }
    const createdRecord: InMemoryRefund = {
      id: `case_${key}`,
      orderId: key,
      amount: input.amount,
      status: cleanRef ? 'awaiting_credit' : 'opened',
      bankReference: cleanRef,
      cancelledAt: now,
      initiatedAt: now,
      referenceAddedAt: cleanRef ? now : undefined,
      createdAt: now,
      updatedAt: now,
    };
    createdRecord.timeline = buildTimeline(createdRecord);
    refundsMap.set(key, createdRecord);
    return { refund: createdRecord, updated: false, totalInMemory: refundsMap.size };
  }

  const caseId = `case_${key}`;
  const { data: existingRow } = await sb
    .from('cases')
    .select('id, version, data')
    .eq('marketplace_id', MARKETPLACE_ID)
    .eq('order_id', key)
    .maybeSingle();

  const prevData = (existingRow?.data as InMemoryRefund | undefined) ?? undefined;
  const cleanRef = incomingRef ?? prevData?.bankReference;
  const isUpdate = Boolean(existingRow);

  const record: InMemoryRefund = prevData
    ? {
        ...prevData,
        amount: input.amount,
        status: prevData.creditConfirmedAt
          ? 'resolved'
          : cleanRef
            ? 'awaiting_credit'
            : 'opened',
        bankReference: cleanRef,
        referenceAddedAt: cleanRef ? (prevData.referenceAddedAt ?? now) : prevData.referenceAddedAt,
        updatedAt: now,
      }
    : {
        id: caseId,
        orderId: key,
        amount: input.amount,
        status: cleanRef ? 'awaiting_credit' : 'opened',
        bankReference: cleanRef,
        cancelledAt: now,
        initiatedAt: now,
        referenceAddedAt: cleanRef ? now : undefined,
        createdAt: now,
        updatedAt: now,
      };

  record.timeline = buildTimeline(record);
  const nextVersion = existingRow ? Number(existingRow.version ?? 1) + 1 : 1;

  const { error: upsertErr } = await sb.from('cases').upsert(
    {
      id: caseId,
      marketplace_id: MARKETPLACE_ID,
      customer_id: CUSTOMER_ID,
      seller_id: SELLER_ID,
      order_id: key,
      status: record.status,
      break_type: 'no_reference',
      version: nextVersion,
      data: record,
      updated_at: now,
    },
    { onConflict: 'marketplace_id,order_id' }
  );

  if (upsertErr) {
    throw new Error(`Supabase upsert failed: ${upsertErr.message}`);
  }

  if (!isUpdate) {
    await appendCaseEvent(sb, caseId, 'shopkart', 'cancelled', { orderId: key, amount: input.amount }, now);
    await appendCaseEvent(sb, caseId, 'shopkart', 'refund_initiated', { orderId: key, amount: input.amount }, now);
    if (cleanRef) {
      await appendCaseEvent(sb, caseId, 'seller', 'reference_added', { orderId: key, bankReference: cleanRef }, now);
    }
  } else if (incomingRef && incomingRef !== prevData?.bankReference) {
    await appendCaseEvent(sb, caseId, 'seller', 'reference_added', { orderId: key, bankReference: incomingRef }, now);
  }

  const { count } = await sb
    .from('cases')
    .select('id', { count: 'exact', head: true })
    .eq('marketplace_id', MARKETPLACE_ID);

  return { refund: record, updated: isUpdate, totalInMemory: count ?? 1 };
}

export async function getRefundByOrderId(orderId: string): Promise<InMemoryRefund | undefined> {
  const key = orderId.trim();
  const sb = getSupabaseAdmin();
  if (!sb) {
    return refundsMap.get(key);
  }

  const { data: row, error } = await sb
    .from('cases')
    .select('data')
    .eq('marketplace_id', MARKETPLACE_ID)
    .eq('order_id', key)
    .maybeSingle();

  if (error || !row?.data) {
    return undefined;
  }
  return row.data as InMemoryRefund;
}

export async function listAllRefunds(): Promise<InMemoryRefund[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return Array.from(refundsMap.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  const { data: rows, error } = await sb
    .from('cases')
    .select('data')
    .eq('marketplace_id', MARKETPLACE_ID)
    .order('updated_at', { ascending: false });

  if (error || !rows) {
    return [];
  }
  return rows.map((r) => r.data as InMemoryRefund).filter(Boolean);
}

export async function setSellerBankReference(
  orderId: string,
  bankReference: string
): Promise<{ ok: true; refund: InMemoryRefund } | { ok: false; message: string }> {
  const key = orderId.trim();
  const cleanRef = bankReference.trim();
  if (!cleanRef) {
    return { ok: false, message: 'Please enter a bank reference (UTR or RRN).' };
  }

  const sb = getSupabaseAdmin();
  const now = new Date().toISOString();

  if (!sb) {
    const existing = refundsMap.get(key);
    if (!existing) {
      return { ok: false, message: `Order ${orderId} not found.` };
    }
    const updated: InMemoryRefund = {
      ...existing,
      bankReference: cleanRef,
      status: existing.creditConfirmedAt ? 'resolved' : 'awaiting_credit',
      referenceAddedAt: existing.referenceAddedAt ?? now,
      updatedAt: now,
    };
    updated.timeline = buildTimeline(updated);
    refundsMap.set(existing.orderId, updated);
    return { ok: true, refund: updated };
  }

  const { data: row } = await sb
    .from('cases')
    .select('id, version, data')
    .eq('marketplace_id', MARKETPLACE_ID)
    .eq('order_id', key)
    .maybeSingle();

  if (!row?.data) {
    return { ok: false, message: `Order ${orderId} not found.` };
  }

  const existing = row.data as InMemoryRefund;
  const updated: InMemoryRefund = {
    ...existing,
    bankReference: cleanRef,
    status: existing.creditConfirmedAt ? 'resolved' : 'awaiting_credit',
    referenceAddedAt: existing.referenceAddedAt ?? now,
    updatedAt: now,
  };
  updated.timeline = buildTimeline(updated);

  const { error: updateErr } = await sb
    .from('cases')
    .update({
      status: updated.status,
      version: Number(row.version ?? 1) + 1,
      data: updated,
      updated_at: now,
    })
    .eq('id', row.id);

  if (updateErr) {
    return { ok: false, message: `Could not update case: ${updateErr.message}` };
  }

  await appendCaseEvent(
    sb,
    row.id,
    'seller',
    'reference_added',
    { orderId: key, bankReference: cleanRef },
    now
  );

  return { ok: true, refund: updated };
}

export async function confirmCustomerCreditProof(
  orderId: string,
  rawInput: string
): Promise<
  | { ok: true; message: string; refund: InMemoryRefund }
  | { ok: false; message: string; refund?: InMemoryRefund }
> {
  const key = orderId.trim();
  const sb = getSupabaseAdmin();

  let existing: InMemoryRefund | undefined;
  let rowVersion = 1;
  let rowId = `case_${key}`;

  if (!sb) {
    existing = refundsMap.get(key);
  } else {
    const { data: row } = await sb
      .from('cases')
      .select('id, version, data')
      .eq('marketplace_id', MARKETPLACE_ID)
      .eq('order_id', key)
      .maybeSingle();
    if (row?.data) {
      existing = row.data as InMemoryRefund;
      rowVersion = Number(row.version ?? 1);
      rowId = row.id;
    }
  }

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
    status: 'resolved',
    creditUtr: check.utr,
    creditNote: check.note,
    creditConfirmedAt: existing.creditConfirmedAt ?? now,
    updatedAt: now,
  };
  updated.timeline = buildTimeline(updated);

  if (!sb) {
    refundsMap.set(existing.orderId, updated);
    return { ok: true, message: check.message, refund: updated };
  }

  const { error: updateErr } = await sb
    .from('cases')
    .update({
      status: 'resolved',
      version: rowVersion + 1,
      data: updated,
      updated_at: now,
    })
    .eq('id', rowId);

  if (updateErr) {
    return { ok: false, message: `Could not confirm credit: ${updateErr.message}`, refund: existing };
  }

  await appendCaseEvent(
    sb,
    rowId,
    'customer',
    'credit_confirmed',
    { orderId: key, utr: check.utr, ...(check.note ? { note: check.note } : {}) },
    now
  );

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
  const expectedSecret = process.env.DUEBACK_SECRET?.trim() || process.env.DEMO_API_KEY?.trim();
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
  const secret = process.env.DUEBACK_SECRET?.trim() || process.env.JWT_SECRET?.trim();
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

export async function verifySessionToken(
  token: string
): Promise<{ valid: true; orderId: string; exp: number } | { valid: false; reason: string }> {
  const parts = token.split('.');

  // Support jose JWT tokens issued by /api/v1/sessions (3 segments)
  if (parts.length === 3) {
    const jwtSecret =
      process.env.JWT_SECRET?.trim() ||
      process.env.DUEBACK_SECRET?.trim() ||
      process.env.REFUNDOS_SECRET?.trim() ||
      (process.env.NODE_ENV !== 'production' ? 'dueback-dev-only-jwt-secret' : '');
    if (!jwtSecret) return { valid: false, reason: 'Server secret not configured.' };

    try {
      const verified = await jwtVerify(token, new TextEncoder().encode(jwtSecret), {
        algorithms: ['HS256'],
      });
      const payload = verified.payload as Record<string, unknown>;
      const caseId = typeof payload.caseId === 'string' ? payload.caseId : '';
      const orderId =
        typeof payload.orderId === 'string'
          ? payload.orderId
          : caseId.startsWith('case_')
            ? caseId.slice('case_'.length)
            : caseId.startsWith('CASE-')
              ? caseId
              : caseId;
      const exp = typeof payload.exp === 'number' ? payload.exp * 1000 : Date.now() + 1800_000;
      if (!orderId) return { valid: false, reason: 'Invalid token payload.' };
      return { valid: true, orderId, exp };
    } catch {
      return { valid: false, reason: 'Invalid or expired session token.' };
    }
  }

  // Legacy 2-segment HMAC token
  const secret = process.env.DUEBACK_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (!secret) return { valid: false, reason: 'Server secret not configured.' };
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
