import type { EvidenceAnalyzeInput, EvidenceResult } from '@/lib/api-types';
import { extractEvidenceFromText } from '@/lib/dueback-engine';
import evidenceFixtures from '@/lib/fixtures/evidence.json';

/**
 * AI Evidence Analysis Stub (Extraction & Comparison Only)
 *
 * Invariant:
 * - This module ONLY extracts references/amounts from text or compares visual return photos
 *   against synced Product metadata.
 * - The deterministic rules engine decides break type, holding party, deadlines, and closure.
 *
 * Keshav owns the live `@google/genai` implementation beyond this stub.
 */
export async function analyzeEvidence(input: EvidenceAnalyzeInput): Promise<EvidenceResult> {
  const analyzedAt = new Date().toISOString();
  const evidenceId = `EV-${Date.now()}`;
  const mode = process.env.DEMO_AI_MODE === 'live' ? 'fixtures' : 'fixtures';

  if (input.type === 'bank_sms') {
    const rawText = input.text?.trim() ?? '';
    if (rawText) {
      const parsed = extractEvidenceFromText(rawText);
      return {
        evidenceId,
        caseId: input.caseId,
        type: 'bank_sms',
        extractedRef: parsed.extractedRef,
        extractedAmountInr: parsed.extractedAmountInr,
        signal: parsed.signal,
        confidence: parsed.confidence,
        summary: parsed.summary,
        provider: mode,
        analyzedAt,
        rawExcerpt: rawText.slice(0, 240),
      };
    }

    const fallback = evidenceFixtures.bank_sms_debit_only;
    return {
      evidenceId,
      caseId: input.caseId,
      type: 'bank_sms',
      extractedAmountInr: input.expectedAmountInr ?? fallback.extractedAmountInr,
      signal: 'unknown',
      confidence: 0.25,
      summary: 'No SMS or statement text provided for extraction.',
      provider: mode,
      analyzedAt,
    };
  }

  const fileHint = (input.fileName ?? '').toLowerCase();
  const textHint = (input.text ?? '').toLowerCase();
  const looksMismatch =
    fileHint.includes('wrong') ||
    fileHint.includes('mismatch') ||
    textHint.includes('wrong') ||
    textHint.includes('mismatch');

  const fixture = looksMismatch
    ? evidenceFixtures.return_photo_mismatch
    : evidenceFixtures.return_photo_match;

  return {
    evidenceId,
    caseId: input.caseId,
    type: 'return_photo',
    signal: fixture.signal as EvidenceResult['signal'],
    confidence: fixture.confidence,
    summary: input.product
      ? `${fixture.summary} (Product: ${input.product.title})`
      : fixture.summary,
    matchedProductAttributes: fixture.matchedProductAttributes,
    discrepancies: fixture.discrepancies,
    provider: mode,
    analyzedAt,
    rawExcerpt: input.fileName ? `file:${input.fileName}` : undefined,
  };
}
