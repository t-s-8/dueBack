import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getHealth } from '@/app/api/health/route';
import { GET as getConsoleCases } from '@/app/api/v1/console/cases/route';
import { POST as postEmbedConfirm } from '@/app/api/v1/embed/confirm/route';
import { GET as getEmbedStatus } from '@/app/api/v1/embed/status/route';
import { POST as postLegacyRefund } from '@/app/api/v1/refunds/route';
import { GET as getSellerRefunds, POST as postSellerRefund } from '@/app/api/v1/seller/refunds/route';
import { POST as postLegacySession } from '@/app/api/v1/sessions/route';
import { signWidgetToken, verifyWidgetTokenFromValue } from '@/server/auth';

const TEST_API_KEY = 'test-a5-dueback-key';
const TEST_CONSOLE_PASS = 'test-a5-console-pass';

const ENV_SNAPSHOT = {
  NODE_ENV: process.env.NODE_ENV,
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  DEMO_API_KEY: process.env.DEMO_API_KEY,
  DUEBACK_SECRET: process.env.DUEBACK_SECRET,
  REFUNDOS_SECRET: process.env.REFUNDOS_SECRET,
  DEMO_CONSOLE_PASSWORD: process.env.DEMO_CONSOLE_PASSWORD,
  JWT_SECRET: process.env.JWT_SECRET,
  DEMO_AI_MODE: process.env.DEMO_AI_MODE,
};

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Request {
  return new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('A5 unified data path (ShopKart -> Embed -> Seller -> Console)', () => {
  beforeEach(() => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'test';
    process.env.DEMO_API_KEY = TEST_API_KEY;
    process.env.DUEBACK_SECRET = TEST_API_KEY;
    delete process.env.REFUNDOS_SECRET;
    process.env.DEMO_CONSOLE_PASSWORD = TEST_CONSOLE_PASS;
    process.env.JWT_SECRET = 'test-a5-jwt-secret-key';
    process.env.DEMO_AI_MODE = 'fixtures';
    delete (globalThis as Record<string, unknown>).__duebackMemoryRepos;
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(ENV_SNAPSHOT)) {
      if (v === undefined) {
        delete (process.env as Record<string, string | undefined>)[k];
      } else {
        (process.env as Record<string, string | undefined>)[k] = v;
      }
    }
    delete (globalThis as Record<string, unknown>).__duebackMemoryRepos;
  });

  it('extracts verifyWidgetTokenFromValue cleanly with case scope enforcement', async () => {
    const { token } = await signWidgetToken({
      caseId: 'RF-2026-SCOPE-1',
      customerId: 'CUST-1',
      marketplaceId: 'MKT-BAZAARNORTH',
    });

    const claims = await verifyWidgetTokenFromValue(token);
    expect(claims.caseId).toBe('RF-2026-SCOPE-1');
    expect(claims.customerId).toBe('CUST-1');
    expect(claims.marketplaceId).toBe('MKT-BAZAARNORTH');

    await expect(verifyWidgetTokenFromValue(token, 'RF-2026-OTHER')).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    });

    await expect(verifyWidgetTokenFromValue('not-a-jwt')).rejects.toMatchObject({
      status: 401,
      code: 'unauthorized',
    });
  });

  it('runs unified ShopKart -> Seller -> Embed -> Confirm flow through repos and engine rules', async () => {
    // 1. ShopKart initiates refund via /api/v1/refunds
    const refundRes = await postLegacyRefund(
      jsonReq(
        'http://localhost:3000/api/v1/refunds',
        'POST',
        { orderId: 'ORD-SHOP-88412', amount: 4999, status: 'initiated' },
        { Authorization: `Bearer ${TEST_API_KEY}` }
      )
    );
    expect(refundRes.status).toBe(201);

    // 2. ShopKart mints session JWT via /api/v1/sessions
    const sessRes = await postLegacySession(
      jsonReq(
        'http://localhost:3000/api/v1/sessions',
        'POST',
        { orderId: 'ORD-SHOP-88412' },
        { Authorization: `Bearer ${TEST_API_KEY}` }
      )
    );
    expect(sessRes.status).toBe(201);
    const { token, caseId } = (await sessRes.json()) as { token: string; caseId: string };
    expect(token).toBeTruthy();

    // 3. /api/v1/embed/status (both ?token= and Bearer) returns the Case projected as EmbedRefundPayload
    const statusQueryRes = await getEmbedStatus(
      new Request(`http://localhost:3000/api/v1/embed/status?token=${encodeURIComponent(token)}`)
    );
    expect(statusQueryRes.status).toBe(200);
    const statusQueryBody = (await statusQueryRes.json()) as {
      ok: boolean;
      orderId: string;
      refund: {
        id: string;
        orderId: string;
        amount: number;
        status: string;
        bankReference?: string;
        creditConfirmedAt?: string;
      };
    };
    expect(statusQueryBody.ok).toBe(true);
    expect(statusQueryBody.orderId).toBe('ORD-SHOP-88412');
    expect(statusQueryBody.refund.id).toBe(caseId);
    expect(statusQueryBody.refund.amount).toBe(4999);
    expect(statusQueryBody.refund.status).toBe('opened');
    expect(statusQueryBody.refund.creditConfirmedAt).toBeUndefined();

    const statusBearerRes = await getEmbedStatus(
      new Request('http://localhost:3000/api/v1/embed/status', {
        headers: { Authorization: `Bearer ${token}` },
      })
    );
    expect(statusBearerRes.status).toBe(200);

    // 4. Seller Desk rejects unauthenticated/wrong-key requests (401), then allows authenticated seller calls
    const unauthSellerGet = await getSellerRefunds(
      new Request('http://localhost:3000/api/v1/seller/refunds')
    );
    expect(unauthSellerGet.status).toBe(401);

    const wrongKeySellerGet = await getSellerRefunds(
      new Request('http://localhost:3000/api/v1/seller/refunds', {
        headers: { 'x-dueback-key': 'wrong-key' },
      })
    );
    expect(wrongKeySellerGet.status).toBe(401);

    const unauthSellerPost = await postSellerRefund(
      jsonReq('http://localhost:3000/api/v1/seller/refunds', 'POST', {
        orderId: 'ORD-SHOP-88412',
        bankReference: 'UTR634590128841',
      })
    );
    expect(unauthSellerPost.status).toBe(401);

    const sellerListRes = await getSellerRefunds(
      new Request('http://localhost:3000/api/v1/seller/refunds', {
        headers: { 'x-dueback-key': TEST_API_KEY },
      })
    );
    expect(sellerListRes.status).toBe(200);
    const sellerListBody = (await sellerListRes.json()) as {
      ok: boolean;
      refunds: Array<{ orderId: string; amount: number; status: string }>;
    };
    expect(sellerListBody.ok).toBe(true);
    expect(sellerListBody.refunds.some((r) => r.orderId === 'ORD-SHOP-88412')).toBe(true);

    const sellerPostRes = await postSellerRefund(
      jsonReq(
        'http://localhost:3000/api/v1/seller/refunds',
        'POST',
        {
          orderId: 'ORD-SHOP-88412',
          bankReference: 'UTR634590128841',
        },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    expect(sellerPostRes.status).toBe(200);
    const sellerPostBody = (await sellerPostRes.json()) as {
      ok: boolean;
      refund: { status: string; bankReference?: string; creditConfirmedAt?: string };
    };
    expect(sellerPostBody.ok).toBe(true);
    expect(sellerPostBody.refund.status).toBe('awaiting_credit');
    expect(sellerPostBody.refund.bankReference).toBe('UTR634590128841');
    expect(sellerPostBody.refund.creditConfirmedAt).toBeUndefined();

    // Console sees the same marketplace case with actor 'seller' in eventLog
    const consoleRes = await getConsoleCases(
      new Request('http://localhost:3000/api/v1/console/cases', {
        headers: { 'x-console-password': TEST_CONSOLE_PASS },
      })
    );
    expect(consoleRes.status).toBe(200);
    const consoleBody = (await consoleRes.json()) as {
      cases: Array<{
        orderId: string;
        threeStates: { processed: { done: boolean } };
        eventLog: Array<{ actor: string }>;
      }>;
    };
    const matchedCase = consoleBody.cases.find((c) => c.orderId === 'ORD-SHOP-88412');
    expect(matchedCase).toBeDefined();
    expect(matchedCase?.threeStates.processed.done).toBe(true);
    expect(matchedCase?.eventLog.some((e) => e.actor === 'seller')).toBe(true);

    // 5. Wrong-amount credit SMS via /api/v1/embed/confirm MUST NOT resolve the case
    const wrongAmountRes = await postEmbedConfirm(
      jsonReq('http://localhost:3000/api/v1/embed/confirm', 'POST', {
        token,
        input: 'Credited Rs 1 UTR 634590128841',
      })
    );
    expect(wrongAmountRes.status).toBe(400);
    const wrongAmountBody = (await wrongAmountRes.json()) as {
      ok: boolean;
      refund: { status: string; creditConfirmedAt?: string };
    };
    expect(wrongAmountBody.ok).toBe(false);
    expect(wrongAmountBody.refund.status).toBe('awaiting_credit');
    expect(wrongAmountBody.refund.creditConfirmedAt).toBeUndefined();

    // 6. Valid credit SMS (matching amount + valid UTR + credit wording) resolves the case
    const validConfirmRes = await postEmbedConfirm(
      jsonReq('http://localhost:3000/api/v1/embed/confirm', 'POST', {
        token,
        input: 'Credited Rs 4999 UTR 634590128841',
      })
    );
    expect(validConfirmRes.status).toBe(200);
    const validConfirmBody = (await validConfirmRes.json()) as {
      ok: boolean;
      refund: {
        status: string;
        bankReference?: string;
        creditUtr?: string;
        creditConfirmedAt?: string;
      };
    };
    expect(validConfirmBody.ok).toBe(true);
    expect(validConfirmBody.refund.status).toBe('resolved');
    expect(validConfirmBody.refund.bankReference).toBe('UTR634590128841');
    expect(validConfirmBody.refund.creditUtr).toBe('634590128841');
    expect(validConfirmBody.refund.creditConfirmedAt).toBeTruthy();

    // Re-checking /api/v1/embed/status shows resolved state
    const afterStatusRes = await getEmbedStatus(
      new Request(`http://localhost:3000/api/v1/embed/status?token=${encodeURIComponent(token)}`)
    );
    expect(afterStatusRes.status).toBe(200);
    const afterStatusBody = (await afterStatusRes.json()) as {
      refund: { status: string; creditConfirmedAt?: string };
    };
    expect(afterStatusBody.refund.status).toBe('resolved');
    expect(afterStatusBody.refund.creditConfirmedAt).toBeTruthy();

    // Subsequent confirm attempt on resolved case is rejected with 409
    const duplicateConfirmRes = await postEmbedConfirm(
      jsonReq('http://localhost:3000/api/v1/embed/confirm', 'POST', {
        token,
        input: 'Credited Rs 4999 UTR 634590128841',
      })
    );
    expect(duplicateConfirmRes.status).toBe(409);
  });

  it('resolves directly via /api/v1/embed/confirm even before seller submits a reference', async () => {
    const refundRes = await postLegacyRefund(
      jsonReq(
        'http://localhost:3000/api/v1/refunds',
        'POST',
        { orderId: 'ORD-DIRECT-991', amount: 2499, status: 'initiated' },
        { Authorization: `Bearer ${TEST_API_KEY}` }
      )
    );
    expect(refundRes.status).toBe(201);

    const sessRes = await postLegacySession(
      jsonReq(
        'http://localhost:3000/api/v1/sessions',
        'POST',
        { orderId: 'ORD-DIRECT-991' },
        { Authorization: `Bearer ${TEST_API_KEY}` }
      )
    );
    const { token } = (await sessRes.json()) as { token: string };

    const confirmRes = await postEmbedConfirm(
      jsonReq('http://localhost:3000/api/v1/embed/confirm', 'POST', {
        token,
        input: 'Credited Rs 2499 UTR 778899001122',
      })
    );
    expect(confirmRes.status).toBe(200);
    const body = (await confirmRes.json()) as {
      ok: boolean;
      refund: { status: string; creditUtr?: string; creditConfirmedAt?: string };
    };
    expect(body.ok).toBe(true);
    expect(body.refund.status).toBe('resolved');
    expect(body.refund.creditUtr).toBe('778899001122');
    expect(body.refund.creditConfirmedAt).toBeTruthy();
  });

  it('/api/health uses repo mode cleanly and rejects missing DB config in production', async () => {
    const devHealthRes = await getHealth(new Request('http://localhost:3000/api/health'));
    expect(devHealthRes.status).toBe(200);
    expect(await devHealthRes.json()).toEqual({
      ok: true,
      storage: 'memory fallback',
      mode: 'memory',
    });

    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const prodHealthRes = await getHealth(new Request('http://localhost:3000/api/health'));
    expect(prodHealthRes.status).toBe(503);
    const prodBody = (await prodHealthRes.json()) as { error: { code: string } };
    expect(prodBody.error.code).toBe('config_missing');
  });
});
