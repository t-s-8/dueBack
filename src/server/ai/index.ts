import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import type { EvidenceAnalyzeInput, EvidenceResult } from '@/lib/api-types';
import { extractEvidenceFromText } from '@/lib/dueback-engine';
import evidenceFixtures from '@/lib/fixtures/evidence.json';

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

const GeminiPhotoSchema = z.object({
  matchesExpectedProduct: z.boolean(),
  confidence: z.number().min(0).max(1),
  summary: z.string().min(1),
  matchedProductAttributes: z.array(z.string()).default([]),
  discrepancies: z.array(z.string()).default([]),
});

const GeminiSmsSchema = z.object({
  extractedRef: z.string().optional(),
  extractedAmountInr: z.number().finite().positive().optional(),
  signal: z.enum(['credit_confirmed', 'debit_present', 'unknown']),
  confidence: z.number().min(0).max(1),
  summary: z.string().min(1),
});

function isLiveGeminiConfigured(): { live: boolean; apiKey: string; model: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const live = process.env.DEMO_AI_MODE === 'live' && Boolean(apiKey);
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  return { live, apiKey, model };
}

function buildPhotoPrompt(input: EvidenceAnalyzeInput): string {
  const productContext = input.product
    ? [
        `Expected product title: ${input.product.title}`,
        `Brand: ${input.product.brand}`,
        `Category: ${input.product.category}`,
        `Description: ${input.product.description}`,
        `Attributes: ${JSON.stringify(input.product.attributes)}`,
      ].join('\n')
    : 'No structured product catalog metadata was attached; evaluate whether the photo depicts a plausible returned retail item consistent with any customer note.';

  return [
    'You are an evidence extraction assistant for a refund reconciliation system.',
    'Inspect the uploaded return photo and compare it against the expected product details.',
    'Respond strictly in JSON matching the requested schema.',
    productContext,
    input.reasonCode ? `Return reason code: ${input.reasonCode}` : '',
    input.text?.trim() ? `Customer note: ${input.text.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function analyzePhotoWithGemini(
  input: EvidenceAnalyzeInput,
  apiKey: string,
  model: string,
  evidenceId: string,
  analyzedAt: string
): Promise<EvidenceResult> {
  const rawB64 = input.imageBase64?.replace(/^data:[^;]+;base64,/i, '').trim() ?? '';
  if (!rawB64) {
    return {
      evidenceId,
      caseId: input.caseId,
      type: 'return_photo',
      signal: 'photo_mismatch',
      confidence: 0,
      summary: 'No image data supplied for live visual inspection; routed to human review.',
      matchedProductAttributes: [],
      discrepancies: ['Missing image payload'],
      provider: 'gemini',
      model,
      analyzedAt,
    };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: [
        { text: buildPhotoPrompt(input) },
        {
          inlineData: {
            mimeType: input.mimeType || 'image/jpeg',
            data: rawB64,
          },
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            matchesExpectedProduct: { type: Type.BOOLEAN },
            confidence: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            matchedProductAttributes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            discrepancies: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['matchesExpectedProduct', 'confidence', 'summary'],
        },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new Error('Empty response from Gemini model.');
    }
    const parsed = GeminiPhotoSchema.parse(JSON.parse(rawText));

    return {
      evidenceId,
      caseId: input.caseId,
      type: 'return_photo',
      signal: parsed.matchesExpectedProduct ? 'photo_match' : 'photo_mismatch',
      confidence: parsed.confidence,
      summary: parsed.summary,
      matchedProductAttributes: parsed.matchedProductAttributes,
      discrepancies: parsed.discrepancies,
      provider: 'gemini',
      model,
      analyzedAt,
      rawExcerpt: input.fileName ? `file:${input.fileName}` : undefined,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Gemini request failed.';
    return {
      evidenceId,
      caseId: input.caseId,
      type: 'return_photo',
      signal: 'photo_mismatch',
      confidence: 0,
      summary: `Live visual inspection unavailable (${reason}); routed to human review.`,
      matchedProductAttributes: [],
      discrepancies: ['Live AI inspection failed; manual review required'],
      provider: 'gemini',
      model,
      analyzedAt,
      rawExcerpt: input.fileName ? `file:${input.fileName}` : undefined,
    };
  }
}

async function analyzeSmsWithGemini(
  rawText: string,
  input: EvidenceAnalyzeInput,
  apiKey: string,
  model: string,
  evidenceId: string,
  analyzedAt: string
): Promise<EvidenceResult> {
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          text: [
            'Extract transaction reference (12-22 alphanumeric UTR/RRN if present), INR amount, and whether this text confirms an inward credit, debit only, or is unknown.',
            `Expected refund amount INR: ${input.expectedAmountInr ?? 'unknown'}`,
            `SMS / statement text:\n${rawText}`,
          ].join('\n\n'),
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            extractedRef: { type: Type.STRING },
            extractedAmountInr: { type: Type.NUMBER },
            signal: {
              type: Type.STRING,
              enum: ['credit_confirmed', 'debit_present', 'unknown'],
            },
            confidence: { type: Type.NUMBER },
            summary: { type: Type.STRING },
          },
          required: ['signal', 'confidence', 'summary'],
        },
      },
    });

    const jsonText = response.text?.trim();
    if (!jsonText) {
      throw new Error('Empty response from Gemini model.');
    }
    const parsed = GeminiSmsSchema.parse(JSON.parse(jsonText));

    return {
      evidenceId,
      caseId: input.caseId,
      type: 'bank_sms',
      extractedRef: parsed.extractedRef?.trim() || undefined,
      extractedAmountInr: parsed.extractedAmountInr,
      signal: parsed.signal,
      confidence: parsed.confidence,
      summary: parsed.summary,
      provider: 'gemini',
      model,
      analyzedAt,
      rawExcerpt: rawText.slice(0, 240),
    };
  } catch {
    const deterministic = extractEvidenceFromText(rawText);
    return {
      evidenceId,
      caseId: input.caseId,
      type: 'bank_sms',
      extractedRef: deterministic.extractedRef,
      extractedAmountInr: deterministic.extractedAmountInr,
      signal: deterministic.signal,
      confidence: deterministic.confidence,
      summary: deterministic.summary,
      provider: 'fixtures',
      analyzedAt,
      rawExcerpt: rawText.slice(0, 240),
    };
  }
}

/**
 * AI Evidence Analysis Layer (Extraction & Visual Comparison Only)
 *
 * Invariant:
 * - This module ONLY extracts references/amounts from text or compares visual return photos
 *   against synced Product metadata.
 * - The deterministic rules engine decides break type, holding party, deadlines, and closure.
 */
export async function analyzeEvidence(input: EvidenceAnalyzeInput): Promise<EvidenceResult> {
  const analyzedAt = new Date().toISOString();
  const evidenceId = `EV-${Date.now()}`;
  const { live, apiKey, model } = isLiveGeminiConfigured();

  if (input.type === 'bank_sms') {
    const rawText = input.text?.trim() ?? '';
    if (!rawText) {
      const fallback = evidenceFixtures.bank_sms_debit_only;
      return {
        evidenceId,
        caseId: input.caseId,
        type: 'bank_sms',
        extractedAmountInr: input.expectedAmountInr ?? fallback.extractedAmountInr,
        signal: 'unknown',
        confidence: 0.25,
        summary: 'No SMS or statement text provided for extraction.',
        provider: 'fixtures',
        analyzedAt,
      };
    }

    if (live) {
      return analyzeSmsWithGemini(rawText, input, apiKey, model, evidenceId, analyzedAt);
    }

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
      provider: 'fixtures',
      analyzedAt,
      rawExcerpt: rawText.slice(0, 240),
    };
  }

  if (live) {
    return analyzePhotoWithGemini(input, apiKey, model, evidenceId, analyzedAt);
  }

  // Offline fixtures path (no filename heuristics)
  const fixture = evidenceFixtures.return_photo_match;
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
    provider: 'fixtures',
    analyzedAt,
    rawExcerpt: input.fileName ? `file:${input.fileName}` : undefined,
  };
}
