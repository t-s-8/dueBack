import fs from 'node:fs';
import path from 'node:path';
import type { Case, RiskRow } from '../src/lib/api-types';

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[k]) process.env[k] = v;
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function reqJson<T>(
  baseUrl: string,
  route: string,
  init: RequestInit = {}
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${route}`, init);
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, data: data as T };
}

async function main() {
  loadEnvLocal();

  const baseUrl = (process.env.GOLDEN_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const apiKey = (process.env.DEMO_API_KEY || process.env.REFUNDOS_SECRET)?.trim();
  const consolePass = process.env.DEMO_CONSOLE_PASSWORD?.trim();

  assert(apiKey, 'Missing DEMO_API_KEY in .env.local or environment.');
  assert(consolePass, 'Missing DEMO_CONSOLE_PASSWORD in .env.local or environment.');

  const results: Array<{ step: string; ok: boolean; detail: string }> = [];

  async function runStep(step: string, fn: () => Promise<string>) {
    try {
      const detail = await fn();
      results.push({ step, ok: true, detail });
      console.log(`PASS | ${step} — ${detail}`);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      results.push({ step, ok: false, detail });
      console.error(`FAIL | ${step} — ${detail}`);
      throw err;
    }
  }

  const runSuffix = Date.now();
  const orderId1 = `ORD-GOLDEN-${runSuffix}`;
  const orderId2 = `ORD-GOLDEN-PHOTO-${runSuffix}`;
  let case1!: Case;
  let token1 = '';

  // Step 1: POST /api/v1/orders then POST /api/v1/cases
  await runStep('Step 1: Order + Case creation (UPI healthy ~2d deadline)', async () => {
    const ord = await reqJson<{ ok: boolean; order: { id: string } }>(
      baseUrl,
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-dueback-key': apiKey,
        },
        body: JSON.stringify({
          order: {
            id: orderId1,
            customerId: 'CUST-1001',
            customerName: 'Ananya Deshmukh',
            sellerId: 'SELL-201',
            sellerName: 'Kaveri Studio.example',
            productId: 'PROD-SELL-201',
            itemName: 'Golden Path Desk Lamp',
            amountInr: 4999,
            paymentMethod: 'upi',
            status: 'cancelled',
            placedAt: new Date().toISOString(),
          },
        }),
      }
    );
    assert(ord.status === 201, `Expected order 201, got ${ord.status}`);

    const created = await reqJson<{ case: Case }>(baseUrl, '/api/v1/cases', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-dueback-key': apiKey,
      },
      body: JSON.stringify({
        orderId: orderId1,
        paymentMethod: 'upi',
        reasonCode: 'defective',
      }),
    });
    assert(created.status === 201, `Expected case 201, got ${created.status}`);
    case1 = created.data.case;
    assert(case1.ruleMatch.breakType === 'none', `Expected breakType 'none', got ${case1.ruleMatch.breakType}`);
    assert(case1.status === 'opened', `Expected status 'opened', got ${case1.status}`);
    assert(case1.deadlineAt, 'Expected non-null deadlineAt');

    const diffHours = (Date.parse(case1.deadlineAt) - Date.parse(case1.createdAt)) / 3_600_000;
    assert(
      diffHours >= 47 && diffHours <= 49,
      `Expected ~48h deadlineAt, got ${diffHours.toFixed(2)}h`
    );
    return `Created ${case1.id} (status=${case1.status}, breakType=${case1.ruleMatch.breakType}, deadline=${diffHours.toFixed(1)}h)`;
  });

  // Step 2: Widget token + embed GET (200) + wrong case (403)
  await runStep('Step 2: Widget token scope (200 own case, 403 wrong case)', async () => {
    const tokRes = await reqJson<{ token: string }>(baseUrl, '/api/v1/widget-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-dueback-key': apiKey,
      },
      body: JSON.stringify({ caseId: case1.id, customerId: case1.customerId }),
    });
    assert(tokRes.status === 201 && tokRes.data.token, `Expected widget-token 201, got ${tokRes.status}`);
    token1 = tokRes.data.token;

    const okEmbed = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/embed/cases/${encodeURIComponent(case1.id)}`,
      { headers: { Authorization: `Bearer ${token1}` } }
    );
    assert(okEmbed.status === 200, `Expected embed GET 200, got ${okEmbed.status}`);

    const wrongEmbed = await reqJson<{ error: { code: string } }>(
      baseUrl,
      '/api/v1/embed/cases/RF-2026-WRONG-CASE',
      { headers: { Authorization: `Bearer ${token1}` } }
    );
    assert(wrongEmbed.status === 403, `Expected wrong-case embed GET 403, got ${wrongEmbed.status}`);
    return `200 on ${case1.id}; 403 on mismatched case`;
  });

  // Step 3: Advance clock 72h -> overdue, escalated, holdingParty set, idempotent across GETs
  await runStep('Step 3: Advance clock 72h + idempotent overdue GETs', async () => {
    const adv = await reqJson<{ overdueCaseIds: string[] }>(
      baseUrl,
      '/api/v1/console/demo/advance-clock',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-console-password': consolePass,
        },
        body: JSON.stringify({ hours: 72 }),
      }
    );
    assert(adv.status === 200, `Expected advance-clock 200, got ${adv.status}`);

    const get1 = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/cases/${encodeURIComponent(case1.id)}`,
      { headers: { 'x-dueback-key': apiKey } }
    );
    assert(get1.status === 200, `Expected GET case 200, got ${get1.status}`);
    const c1 = get1.data.case;
    assert(c1.overdue === true, 'Expected overdue=true');
    assert(c1.status === 'escalated', `Expected status='escalated', got ${c1.status}`);
    assert(c1.ruleMatch.holdingParty !== null, 'Expected holdingParty to be set');

    const count1 = c1.eventLog.length;
    const get2 = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/cases/${encodeURIComponent(case1.id)}`,
      { headers: { 'x-dueback-key': apiKey } }
    );
    const get3 = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/cases/${encodeURIComponent(case1.id)}`,
      { headers: { 'x-dueback-key': apiKey } }
    );
    assert(get2.data.case.eventLog.length === count1, 'Event count grew on 2nd GET');
    assert(get3.data.case.eventLog.length === count1, 'Event count grew on 3rd GET');
    return `overdue=true, status=${c1.status}, holdingParty=${c1.ruleMatch.holdingParty}, events=${count1} (stable)`;
  });

  // Step 4: Debit SMS must NOT resolve
  await runStep('Step 4: Debit SMS does NOT resolve case', async () => {
    const res = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/embed/cases/${encodeURIComponent(case1.id)}/evidence`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token1}`,
        },
        body: JSON.stringify({
          type: 'bank_sms',
          text: 'Debit of Rs 4999 UTR 123456789012',
        }),
      }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.data.case.status !== 'resolved', 'Debit SMS must not resolve case');
    return `status=${res.data.case.status} (remained unresolved)`;
  });

  // Step 5: Wrong credit amount must NOT resolve
  await runStep('Step 5: Wrong amount credit SMS does NOT resolve case', async () => {
    const res = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/embed/cases/${encodeURIComponent(case1.id)}/evidence`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token1}`,
        },
        body: JSON.stringify({
          type: 'bank_sms',
          text: 'Credited Rs 1 UTR 123456789012',
        }),
      }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.data.case.status !== 'resolved', 'Wrong amount must not resolve case');
    return `status=${res.data.case.status} (remained unresolved)`;
  });

  // Step 6: Matching credit SMS resolves case
  await runStep('Step 6: Valid credit SMS resolves case', async () => {
    const res = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/embed/cases/${encodeURIComponent(case1.id)}/evidence`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token1}`,
        },
        body: JSON.stringify({
          type: 'bank_sms',
          text: 'Credited Rs 4999 UTR 123456789012',
        }),
      }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(res.data.case.status === 'resolved', `Expected resolved, got ${res.data.case.status}`);
    assert(res.data.case.threeStates.credited.done === true, 'Expected threeStates.credited.done=true');
    return `status=${res.data.case.status}, credited=true`;
  });

  // Step 7: Second case + return_photo wrong-item.jpg -> EVIDENCE_MISMATCH + human-review flag
  await runStep('Step 7: Return photo mismatch flags EVIDENCE_MISMATCH + human review', async () => {
    const created2 = await reqJson<{ case: Case }>(baseUrl, '/api/v1/cases', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-dueback-key': apiKey,
      },
      body: JSON.stringify({
        orderId: orderId2,
        customerId: 'CUST-1002',
        customerName: 'Rohan Kulkarni',
        sellerId: 'SELL-202',
        sellerName: 'Veda Peripherals.example',
        productId: 'PROD-SELL-202',
        itemName: 'Mechanical Keyboard',
        amountInr: 4999,
        paymentMethod: 'upi',
        reasonCode: 'wrong_item',
        phase: 'return',
      }),
    });
    assert(created2.status === 201, `Expected case2 201, got ${created2.status}`);
    const case2 = created2.data.case;

    const tok2Res = await reqJson<{ token: string }>(baseUrl, '/api/v1/widget-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-dueback-key': apiKey,
      },
      body: JSON.stringify({ caseId: case2.id, customerId: case2.customerId }),
    });
    assert(tok2Res.status === 201, `Expected token2 201, got ${tok2Res.status}`);

    const photoRes = await reqJson<{ case: Case }>(
      baseUrl,
      `/api/v1/embed/cases/${encodeURIComponent(case2.id)}/evidence`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tok2Res.data.token}`,
        },
        body: JSON.stringify({
          type: 'return_photo',
          fileName: 'wrong-item.jpg',
        }),
      }
    );
    assert(photoRes.status === 200, `Expected photo 200, got ${photoRes.status}`);
    const updated2 = photoRes.data.case;
    const hasMismatchFlag =
      updated2.ruleMatch.unclearReason?.includes('EVIDENCE_MISMATCH') ||
      updated2.eventLog.some((e) => e.action.includes('EVIDENCE_MISMATCH'));
    const hasHumanReviewFlag = updated2.eventLog.some(
      (e) => e.metadata && e.metadata.humanReviewRequired === true
    );
    assert(hasMismatchFlag, 'Expected EVIDENCE_MISMATCH flag on case');
    assert(hasHumanReviewFlag, 'Expected humanReviewRequired=true flag on event');
    return `case=${case2.id}, EVIDENCE_MISMATCH=true, humanReviewRequired=true`;
  });

  // Step 8: Console risk endpoints have >= 1 REVIEW_REQUIRED row each
  await runStep('Step 8: Console risk customers & sellers include REVIEW_REQUIRED', async () => {
    const custRes = await reqJson<{ rows: RiskRow[] }>(
      baseUrl,
      '/api/v1/console/risk/customers',
      { headers: { 'x-console-password': consolePass } }
    );
    assert(custRes.status === 200, `Expected customer risk 200, got ${custRes.status}`);
    const custReview = custRes.data.rows.filter((r) => r.tier === 'REVIEW_REQUIRED');
    assert(custReview.length >= 1, 'Expected at least 1 REVIEW_REQUIRED customer');

    const sellRes = await reqJson<{ rows: RiskRow[] }>(
      baseUrl,
      '/api/v1/console/risk/sellers',
      { headers: { 'x-console-password': consolePass } }
    );
    assert(sellRes.status === 200, `Expected seller risk 200, got ${sellRes.status}`);
    const sellReview = sellRes.data.rows.filter((r) => r.tier === 'REVIEW_REQUIRED');
    assert(sellReview.length >= 1, 'Expected at least 1 REVIEW_REQUIRED seller');
    return `customers REVIEW_REQUIRED=${custReview.length}, sellers REVIEW_REQUIRED=${sellReview.length}`;
  });

  // Step 9: demo/reset re-seeds ~60 cases and resets clockOffsetHours to 0
  await runStep('Step 9: demo/reset restores ~60 cases and clockOffsetHours=0', async () => {
    const resetRes = await reqJson<{
      resetCount: number;
      clockOffsetHours: number;
      seededCases: number;
    }>(baseUrl, '/api/v1/console/demo/reset', {
      method: 'POST',
      headers: { 'x-console-password': consolePass },
    });
    assert(resetRes.status === 200, `Expected reset 200, got ${resetRes.status}`);
    assert(resetRes.data.clockOffsetHours === 0, `Expected clockOffsetHours=0, got ${resetRes.data.clockOffsetHours}`);

    const listRes = await reqJson<{ cases: Case[]; total: number; serverTime: string }>(
      baseUrl,
      '/api/v1/console/cases',
      { headers: { 'x-console-password': consolePass } }
    );
    assert(listRes.status === 200, `Expected console cases 200, got ${listRes.status}`);
    assert(
      listRes.data.total >= 55 && listRes.data.total <= 65,
      `Expected ~60 seeded cases, got ${listRes.data.total}`
    );
    const driftMinutes = Math.abs(Date.parse(listRes.data.serverTime) - Date.now()) / 60_000;
    assert(driftMinutes < 5, `Expected clock reset near real time, drift=${driftMinutes.toFixed(1)}m`);
    return `cases=${listRes.data.total}, clockOffsetHours=${resetRes.data.clockOffsetHours}`;
  });

  console.log(`\nALL ${results.length}/${results.length} GOLDEN-PATH STEPS PASSED.`);
}

main().catch((err) => {
  console.error('\nGolden-path integration run failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
