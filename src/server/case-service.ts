import type { Case, CaseEvent, RiskRow } from '@/lib/api-types';
import {
  applyEvidence,
  closeUnresolved,
  confirmCredit,
  createCase,
  escalate,
  mapBankDirection,
  unmapBankDirection,
  type CounterpartiesInput,
} from '@/lib/dueback-engine';
import riskFixtures from '@/lib/fixtures/risk.json';
import { analyzeEvidence } from '@/server/ai';
import { getMarketplaceNow, refreshCaseOverdue } from './clock';
import { HttpError } from './http';
import { NotFoundError, type MarketplaceRecord, type RepoBundle } from './repos';

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function defaultCounterparties(
  marketplace: MarketplaceRecord,
  sellerName: string,
  order?: {
    gatewayName?: string;
    acquiringBankName?: string;
    issuingBankName?: string;
  }
): CounterpartiesInput {
  return {
    marketplace: { id: marketplace.id, name: marketplace.name, isSimulated: false },
    seller: { name: sellerName, isSimulated: false },
    gateway: { name: order?.gatewayName || 'PayBridge Rail (Simulated)', isSimulated: true },
    acquiringBank: {
      name: order?.acquiringBankName || 'Indus Merchant Bank (Simulated)',
      isSimulated: true,
    },
    issuingBank: {
      name: order?.issuingBankName || 'Deccan Citizen Bank (Simulated)',
      isSimulated: true,
    },
  };
}

export async function loadCaseWithOverdueRefresh(
  repos: RepoBundle,
  marketplace: MarketplaceRecord,
  caseId: string,
  realNow: Date = new Date()
): Promise<Case> {
  const found = await repos.cases.findById(marketplace.id, caseId);
  if (!found) {
    throw new NotFoundError(`Case ${caseId} not found.`);
  }
  const now = getMarketplaceNow(marketplace, realNow);
  return refreshCaseOverdue(repos, marketplace, found, now);
}

export async function createCaseOrReplay(
  repos: RepoBundle,
  marketplace: MarketplaceRecord,
  input: Parameters<typeof createCase>[0],
  realNow: Date = new Date()
): Promise<{ case: Case; created: boolean }> {
  const existing = await repos.cases.findByOrderId(marketplace.id, input.orderId);
  if (existing) {
    const now = getMarketplaceNow(marketplace, realNow);
    const refreshed = await refreshCaseOverdue(repos, marketplace, existing, now);
    return { case: refreshed, created: false };
  }

  const now = getMarketplaceNow(marketplace, realNow);
  const outcome = createCase(input, now);
  const { case: persisted, created } = await repos.cases.createIdempotent(outcome.case);
  if (created) {
    await repos.events.append(outcome.events, marketplace.id);
  }
  return { case: persisted, created };
}

export async function mutateCase(
  repos: RepoBundle,
  marketplace: MarketplaceRecord,
  caseId: string,
  expectedVersion: number | undefined,
  mutator: (
    current: Case,
    now: Date
  ) => { nextCase: Case; events: CaseEvent[] } | Promise<{ nextCase: Case; events: CaseEvent[] }>,
  realNow: Date = new Date()
): Promise<Case> {
  const current = await loadCaseWithOverdueRefresh(repos, marketplace, caseId, realNow);
  if (expectedVersion !== undefined && current.version !== expectedVersion) {
    throw new HttpError(
      409,
      'conflict',
      `Version conflict on case ${caseId}: expected ${expectedVersion}, actual ${current.version}.`
    );
  }

  const now = getMarketplaceNow(marketplace, realNow);
  const { nextCase, events } = await mutator(current, now);
  const saved = await repos.cases.saveWithVersion(nextCase, current.version);
  if (events.length > 0) {
    await repos.events.append(events, marketplace.id);
  }
  return saved;
}

export async function ingestEmbedEvidence(
  repos: RepoBundle,
  marketplace: MarketplaceRecord,
  caseId: string,
  payload: {
    type: 'bank_sms' | 'return_photo';
    text?: string;
    imageBase64?: string;
    mimeType?: string;
    fileName?: string;
  },
  realNow: Date = new Date()
) {
  if (payload.type === 'bank_sms' && !payload.text?.trim()) {
    throw new HttpError(400, 'bad_request', 'text is required for bank_sms evidence.');
  }

  if (payload.type === 'return_photo') {
    const isLiveAi = process.env.DEMO_AI_MODE === 'live';
    if (!payload.imageBase64?.trim()) {
      if (isLiveAi || (!payload.fileName?.trim() && !payload.text?.trim())) {
        throw new HttpError(400, 'bad_request', 'imageBase64 is required for return_photo evidence.');
      }
    } else {
      const cleanB64 = payload.imageBase64.replace(/^data:[^;]+;base64,/i, '').trim();
      const byteLength = Buffer.from(cleanB64, 'base64').byteLength;
      if (byteLength === 0) {
        throw new HttpError(400, 'bad_request', 'Invalid base64 image payload.');
      }
      if (byteLength > MAX_IMAGE_BYTES) {
        throw new HttpError(400, 'bad_request', 'Return photo exceeds maximum 3 MB size limit.');
      }
      if (payload.mimeType && !ALLOWED_IMAGE_MIMES.has(payload.mimeType.toLowerCase())) {
        throw new HttpError(
          400,
          'bad_request',
          'Unsupported image mimeType. Allowed: image/jpeg, image/png, image/webp.'
        );
      }
    }
  }

  const current = await loadCaseWithOverdueRefresh(repos, marketplace, caseId, realNow);
  if (current.status === 'resolved' || current.status === 'closed_unresolved') {
    throw new HttpError(
      409,
      'conflict',
      `Case ${current.id} is already ${current.status === 'resolved' ? 'resolved' : 'closed'}.`
    );
  }

  const product = current.productId
    ? await repos.products.findById(marketplace.id, current.productId)
    : null;

  const aiResult = await analyzeEvidence({
    caseId: current.id,
    type: payload.type,
    text: payload.text,
    imageBase64: payload.imageBase64,
    mimeType: payload.mimeType,
    fileName: payload.fileName,
    expectedAmountInr: current.amountInr,
    product: product ?? undefined,
    reasonCode: current.reasonCode,
  });

  const now = getMarketplaceNow(marketplace, realNow);
  const aiEvent: CaseEvent = {
    id: `LOG-${current.id}-${now.getTime()}-${current.eventLog.length + 1}`,
    caseId: current.id,
    seq: current.eventLog.length + 1,
    timestamp: now.toISOString(),
    actor: 'ai_extractor',
    action: `AI Extraction (${payload.type})`,
    detail: aiResult.summary,
    metadata: {
      provider: aiResult.provider,
      confidence: aiResult.confidence,
      signal: aiResult.signal,
    },
  };

  const withAiEvent: Case = {
    ...current,
    eventLog: [...current.eventLog, aiEvent],
  };

  const direction = unmapBankDirection(aiResult.signal);
  const mappedSignal =
    payload.type === 'bank_sms' ? mapBankDirection(direction) : aiResult.signal;

  const outcome = applyEvidence(
    withAiEvent,
    {
      type: payload.type,
      sourceLabel: payload.type === 'bank_sms' ? 'Shopper Bank SMS (Embed)' : 'Shopper Return Photo (Embed)',
      text: payload.text,
      fileName: payload.fileName,
      extractedRef: aiResult.extractedRef,
      extractedAmountInr: aiResult.extractedAmountInr,
      direction,
      signal: mappedSignal,
      confidence: aiResult.confidence,
      ...(payload.type === 'return_photo'
        ? {
            photo: {
              sameProductLikelihood: aiResult.signal === 'photo_mismatch' ? 0.25 : aiResult.confidence,
              modelMatch: aiResult.signal !== 'photo_mismatch',
            },
          }
        : {}),
    },
    now
  );

  if (!outcome.ok) {
    throw new HttpError(outcome.code === 'ALREADY_RESOLVED' ? 409 : 400, outcome.code?.toLowerCase() ?? 'bad_request', outcome.message);
  }

  const saved = await repos.cases.saveWithVersion(outcome.case, current.version);
  await repos.events.append([aiEvent, ...outcome.events], marketplace.id);

  return { case: saved, evidence: aiResult };
}

export function escalateWithEngine(current: Case, note: string | undefined, now: Date) {
  const outcome = escalate(current, { note }, now);
  if (!outcome.ok) {
    throw new HttpError(409, 'conflict', outcome.message);
  }
  return { nextCase: outcome.case, events: outcome.events };
}

export function confirmCreditWithEngine(current: Case, utr: string, now: Date) {
  const outcome = confirmCredit(current, { utr, actor: 'support_agent' }, now);
  if (!outcome.ok) {
    throw new HttpError(409, 'conflict', outcome.message);
  }
  return { nextCase: outcome.case, events: outcome.events };
}

export function closeUnresolvedWithEngine(current: Case, reason: string, now: Date) {
  const outcome = closeUnresolved(current, { reason, actor: 'support_agent' }, now);
  if (!outcome.ok) {
    throw new HttpError(409, 'conflict', outcome.message);
  }
  return { nextCase: outcome.case, events: outcome.events };
}

export function getRiskRows(type: 'customer' | 'seller'): RiskRow[] {
  return (riskFixtures as RiskRow[]).filter((row) => row.type === type);
}
