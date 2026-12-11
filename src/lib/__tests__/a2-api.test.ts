import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as syncProducts } from '@/app/api/v1/products/sync/route';
import { POST as createOrder } from '@/app/api/v1/orders/route';
import { GET as listCases, POST as createCaseRoute } from '@/app/api/v1/cases/route';
import { GET as getCaseById } from '@/app/api/v1/cases/[id]/route';
import { POST as mintWidgetToken } from '@/app/api/v1/widget-token/route';
import { POST as legacySession } from '@/app/api/v1/sessions/route';
import { POST as legacyRefund } from '@/app/api/v1/refunds/route';
import { GET as getEmbedCase } from '@/app/api/v1/embed/cases/[id]/route';
import { POST as postEmbedEvidence } from '@/app/api/v1/embed/cases/[id]/evidence/route';
import { GET as listConsoleCases } from '@/app/api/v1/console/cases/route';
import { POST as confirmCreditRoute } from '@/app/api/v1/console/cases/[id]/confirm-credit/route';
import { POST as escalateRoute } from '@/app/api/v1/console/cases/[id]/escalate/route';
import { POST as advanceClockRoute } from '@/app/api/v1/console/demo/advance-clock/route';
import { POST as resetDemoRoute } from '@/app/api/v1/console/demo/reset/route';
import { ConflictError, getRepos } from '@/server/repos';

const TEST_API_KEY = 'test-dueback-key';
const TEST_LEGACY_SECRET = 'legacy-shop-secret';
const TEST_CONSOLE_PASS = 'test-console-pass';
const TEST_JWT_SECRET = 'test-jwt-secret-at-least-32-bytes-long';

function jsonReq(url: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('A2 API & repository integration', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    delete (globalThis as Record<string, unknown>).__duebackMemoryRepos;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.DEMO_API_KEY = TEST_API_KEY;
    process.env.REFUNDOS_SECRET = TEST_LEGACY_SECRET;
    process.env.DEMO_CONSOLE_PASSWORD = TEST_CONSOLE_PASS;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    delete (globalThis as Record<string, unknown>).__duebackMemoryRepos;
  });

  it('creates a case (201) and is idempotent per (marketplaceId, orderId) returning 200', async () => {
    const firstRes = await createCaseRoute(
      jsonReq(
        'http://localhost:3000/api/v1/cases',
        'POST',
        {
          orderId: 'ORD-A2-100',
          customerId: 'CUST-1',
          customerName: 'Ananya Deshmukh',
          sellerId: 'SELL-1',
          sellerName: 'Kaveri Studio',
          productId: 'PROD-1',
          itemName: 'Brass Lamp',
          amountInr: 4999,
          paymentMethod: 'upi',
          reasonCode: 'not_received',
          phase: 'refund',
        },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    expect(firstRes.status).toBe(201);
    const firstBody = (await firstRes.json()) as { case: { id: string; status: string; version: number } };
    expect(firstBody.case.status).toBe('opened');
    expect(firstBody.case.version).toBe(1);

    const replayRes = await createCaseRoute(
      jsonReq(
        'http://localhost:3000/api/v1/cases',
        'POST',
        {
          orderId: 'ORD-A2-100',
          reasonCode: 'not_received',
        },
        { Authorization: `Bearer ${TEST_API_KEY}` }
      )
    );
    expect(replayRes.status).toBe(200);
    const replayBody = (await replayRes.json()) as { case: { id: string } };
    expect(replayBody.case.id).toBe(firstBody.case.id);
  });

  it('returns 401 for wrong API key and wrong console password, and accepts REFUNDOS_SECRET fallback', async () => {
    const wrongKeyRes = await listCases(
      jsonReq('http://localhost:3000/api/v1/cases', 'GET', undefined, {
        'x-dueback-key': 'wrong-key',
      })
    );
    expect(wrongKeyRes.status).toBe(401);
    expect(await wrongKeyRes.json()).toMatchObject({
      error: { code: 'unauthorized' },
    });

    const wrongConsoleRes = await listConsoleCases(
      jsonReq('http://localhost:3000/api/v1/console/cases', 'GET', undefined, {
        'x-console-password': 'bad-password',
      })
    );
    expect(wrongConsoleRes.status).toBe(401);
    expect(await wrongConsoleRes.json()).toMatchObject({
      error: { code: 'unauthorized' },
    });

    const fallbackRes = await listCases(
      jsonReq('http://localhost:3000/api/v1/cases', 'GET', undefined, {
        Authorization: `Bearer ${TEST_LEGACY_SECRET}`,
      })
    );
    expect(fallbackRes.status).toBe(200);
  });

  it('scopes widget JWT to a single case and returns 403 for another case', async () => {
    const resA = await createCaseRoute(
      jsonReq(
        'http://localhost:3000/api/v1/cases',
        'POST',
        { orderId: 'ORD-CASE-A', customerId: 'CUST-A', amountInr: 1200, reasonCode: 'defective' },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    const caseA = ((await resA.json()) as { case: { id: string } }).case;

    const resB = await createCaseRoute(
      jsonReq(
        'http://localhost:3000/api/v1/cases',
        'POST',
        { orderId: 'ORD-CASE-B', customerId: 'CUST-B', amountInr: 2200, reasonCode: 'defective' },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    const caseB = ((await resB.json()) as { case: { id: string } }).case;

    const tokenRes = await mintWidgetToken(
      jsonReq(
        'http://localhost:3000/api/v1/widget-token',
        'POST',
        { caseId: caseA.id, customerId: 'CUST-A' },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    expect(tokenRes.status).toBe(201);
    const { token } = (await tokenRes.json()) as { token: string };

    const okEmbed = await getEmbedCase(
      jsonReq(`http://localhost:3000/api/v1/embed/cases/${caseA.id}`, 'GET', undefined, {
        Authorization: `Bearer ${token}`,
      }),
      { params: Promise.resolve({ id: caseA.id }) }
    );
    expect(okEmbed.status).toBe(200);

    const forbiddenEmbed = await getEmbedCase(
      jsonReq(`http://localhost:3000/api/v1/embed/cases/${caseB.id}`, 'GET', undefined, {
        Authorization: `Bearer ${token}`,
      }),
      { params: Promise.resolve({ id: caseB.id }) }
    );
    expect(forbiddenEmbed.status).toBe(403);
    expect(await forbiddenEmbed.json()).toMatchObject({
      error: { code: 'forbidden' },
    });
  });

  it('enforces optimistic version locking (409) and ?since=<version> (304)', async () => {
    const createdRes = await createCaseRoute(
      jsonReq(
        'http://localhost:3000/api/v1/cases',
        'POST',
        {
          orderId: 'ORD-VER-1',
          customerId: 'CUST-V1',
          amountInr: 4999,
          reasonCode: 'not_received',
          breakType: 'paid_not_credited',
        },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    const created = ((await createdRes.json()) as { case: { id: string; version: number } }).case;
    expect(created.version).toBe(1);

    const notModified = await getCaseById(
      jsonReq(`http://localhost:3000/api/v1/cases/${created.id}?since=1`, 'GET', undefined, {
        'x-dueback-key': TEST_API_KEY,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(notModified.status).toBe(304);

    // Mutate via console escalate (bumps version 1 -> 2)
    const escRes = await escalateRoute(
      jsonReq(
        `http://localhost:3000/api/v1/console/cases/${created.id}/escalate`,
        'POST',
        { note: 'Dispatched', expectedVersion: 1 },
        { 'x-console-password': TEST_CONSOLE_PASS }
      ),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(escRes.status).toBe(200);
    const escalated = ((await escRes.json()) as { case: { version: number } }).case;
    expect(escalated.version).toBe(2);

    // ?since=1 now returns 200 with updated case
    const updatedGet = await getCaseById(
      jsonReq(`http://localhost:3000/api/v1/cases/${created.id}?since=1`, 'GET', undefined, {
        'x-dueback-key': TEST_API_KEY,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(updatedGet.status).toBe(200);

    // Stale expectedVersion=1 returns 409 conflict
    const staleRes = await confirmCreditRoute(
      jsonReq(
        `http://localhost:3000/api/v1/console/cases/${created.id}/confirm-credit`,
        'POST',
        { utr: '634590128841', expectedVersion: 1 },
        { 'x-console-password': TEST_CONSOLE_PASS }
      ),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(staleRes.status).toBe(409);
    expect(await staleRes.json()).toMatchObject({
      error: { code: 'conflict' },
    });

    // Direct repository version check also throws ConflictError
    const repos = getRepos();
    const current = await repos.cases.findById('MKT-BAZAARNORTH', created.id);
    await expect(repos.cases.saveWithVersion(current!, 1)).rejects.toBeInstanceOf(ConflictError);
  });

  it('advance-clock marks a healthy case overdue exactly once across repeated reads/advances', async () => {
    const createdRes = await createCaseRoute(
      jsonReq(
        'http://localhost:3000/api/v1/cases',
        'POST',
        {
          orderId: 'ORD-CLK-1',
          customerId: 'CUST-CLK',
          amountInr: 1800,
          paymentMethod: 'wallet', // 24h deadline
          reasonCode: 'not_received',
        },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    const created = ((await createdRes.json()) as { case: { id: string } }).case;

    const adv1 = await advanceClockRoute(
      jsonReq(
        'http://localhost:3000/api/v1/console/demo/advance-clock',
        'POST',
        { hours: 25 },
        { 'x-console-password': TEST_CONSOLE_PASS }
      )
    );
    expect(adv1.status).toBe(200);
    const adv1Body = (await adv1.json()) as { overdueCaseIds: string[] };
    expect(adv1Body.overdueCaseIds).toContain(created.id);

    const getAfter1 = await getCaseById(
      jsonReq(`http://localhost:3000/api/v1/cases/${created.id}`, 'GET', undefined, {
        'x-dueback-key': TEST_API_KEY,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    const caseAfter1 = ((await getAfter1.json()) as {
      case: { status: string; overdue: boolean; version: number; eventLog: Array<{ action: string }>; ruleMatch: { breakType: string } };
    }).case;
    expect(caseAfter1.overdue).toBe(true);
    expect(caseAfter1.status).toBe('escalated');
    expect(caseAfter1.ruleMatch.breakType).toBe('stuck_settlement');

    // Advance clock again and read again — must remain idempotent (no duplicate overdue event)
    await advanceClockRoute(
      jsonReq(
        'http://localhost:3000/api/v1/console/demo/advance-clock',
        'POST',
        { hours: 10 },
        { 'x-console-password': TEST_CONSOLE_PASS }
      )
    );
    const getAfter2 = await getCaseById(
      jsonReq(`http://localhost:3000/api/v1/cases/${created.id}`, 'GET', undefined, {
        'x-dueback-key': TEST_API_KEY,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    const caseAfter2 = ((await getAfter2.json()) as {
      case: { version: number; eventLog: Array<{ action: string }> };
    }).case;
    expect(caseAfter2.version).toBe(caseAfter1.version);
    expect(caseAfter2.eventLog).toHaveLength(caseAfter1.eventLog.length);
  });

  it('supports product sync, orders, embed evidence extraction + 3MB guard, legacy /refunds + /sessions, and demo/reset', async () => {
    const prodRes = await syncProducts(
      jsonReq(
        'http://localhost:3000/api/v1/products/sync',
        'POST',
        [
          {
            id: 'PROD-SYNC-1',
            title: 'Brass Lamp',
            description: 'Desk lamp',
            category: 'Lighting',
            brand: 'Kaveri',
            priceInr: 4999,
            imageUrls: [],
            attributes: { material: 'Brass' },
          },
        ],
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    expect(prodRes.status).toBe(200);

    const ordRes = await createOrder(
      jsonReq(
        'http://localhost:3000/api/v1/orders',
        'POST',
        {
          order: {
            id: 'ORD-EV-1',
            customerId: 'CUST-EV',
            customerName: 'Ananya',
            sellerId: 'SELL-1',
            sellerName: 'Kaveri',
            productId: 'PROD-SYNC-1',
            itemName: 'Brass Lamp',
            amountInr: 4999,
            paymentMethod: 'upi',
            status: 'cancelled',
            placedAt: '2026-12-01T10:00:00.000Z',
          },
        },
        { 'x-dueback-key': TEST_API_KEY }
      )
    );
    expect(ordRes.status).toBe(201);

    // Legacy /refunds + /sessions flow
    const refundRes = await legacyRefund(
      jsonReq(
        'http://localhost:3000/api/v1/refunds',
        'POST',
        { orderId: 'ORD-EV-1', amount: 4999, status: 'initiated' },
        { Authorization: `Bearer ${TEST_LEGACY_SECRET}` }
      )
    );
    expect(refundRes.status).toBe(201);
    const refundBody = (await refundRes.json()) as { ok: boolean; refund: { id: string } };
    expect(refundBody.ok).toBe(true);

    const sessRes = await legacySession(
      jsonReq(
        'http://localhost:3000/api/v1/sessions',
        'POST',
        { orderId: 'ORD-EV-1' },
        { Authorization: `Bearer ${TEST_LEGACY_SECRET}` }
      )
    );
    expect(sessRes.status).toBe(201);
    const { token } = (await sessRes.json()) as { token: string };

    // Oversized image > 3MB rejected with 400
    const oversizedB64 = Buffer.alloc(3 * 1024 * 1024 + 10, 1).toString('base64');
    const bigRes = await postEmbedEvidence(
      jsonReq(
        `http://localhost:3000/api/v1/embed/cases/${refundBody.refund.id}/evidence`,
        'POST',
        {
          type: 'return_photo',
          imageBase64: oversizedB64,
          mimeType: 'image/jpeg',
          fileName: 'big.jpg',
        },
        { Authorization: `Bearer ${token}` }
      ),
      { params: Promise.resolve({ id: refundBody.refund.id }) }
    );
    expect(bigRes.status).toBe(400);

    // Valid bank SMS resolves case and logs ai_extractor event
    const smsRes = await postEmbedEvidence(
      jsonReq(
        `http://localhost:3000/api/v1/embed/cases/${refundBody.refund.id}/evidence`,
        'POST',
        {
          type: 'bank_sms',
          text: '11 Dec CR Rs 4,999.00 REF 634590128841 BAZAARNORTH REFUND',
        },
        { Authorization: `Bearer ${token}` }
      ),
      { params: Promise.resolve({ id: refundBody.refund.id }) }
    );
    expect(smsRes.status).toBe(200);
    const smsBody = (await smsRes.json()) as {
      case: { status: string; eventLog: Array<{ actor: string }> };
      evidence: { signal: string };
    };
    expect(smsBody.case.status).toBe('resolved');
    expect(smsBody.evidence.signal).toBe('credit_confirmed');
    expect(smsBody.case.eventLog.some((e) => e.actor === 'ai_extractor')).toBe(true);

    // demo/reset clears cases and resets clock
    const resetRes = await resetDemoRoute(
      jsonReq('http://localhost:3000/api/v1/console/demo/reset', 'POST', undefined, {
        'x-console-password': TEST_CONSOLE_PASS,
      })
    );
    expect(resetRes.status).toBe(200);
    expect((await resetRes.json()) as { resetCount: number }).toMatchObject({ resetCount: 1 });
  });

  it('fails with 503 config_missing in production when Supabase env vars are absent', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const res = await listCases(
      jsonReq('http://localhost:3000/api/v1/cases', 'GET', undefined, {
        'x-dueback-key': TEST_API_KEY,
      })
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      error: { code: 'config_missing' },
    });
  });
});
