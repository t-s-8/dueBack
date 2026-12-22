import { verifyWidgetTokenFromValue } from '@/server/auth';
import { ingestEmbedEvidence } from '@/server/case-service';
import { getMarketplaceNow } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, HttpError } from '@/server/http';
import { caseToEmbedPayload } from '@/server/refund-views';
import { getRepos, NotFoundError } from '@/server/repos';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

function extractBearerToken(request: Request): string {
  const auth = request.headers.get('authorization')?.trim() ?? '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? '';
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

  const { token, input } = body as Record<string, unknown>;
  const rawToken =
    typeof token === 'string' && token.trim() ? token.trim() : extractBearerToken(request);
  if (!rawToken) {
    return Response.json({ ok: false, message: 'Missing session token.' }, { status: 400 });
  }
  if (typeof input !== 'string' || !input.trim()) {
    return Response.json(
      { ok: false, message: 'Please paste your bank SMS or UTR.' },
      { status: 400 }
    );
  }

  try {
    const claims = await verifyWidgetTokenFromValue(rawToken);
    const repos = getRepos();
    const marketplace = await repos.marketplaces.findById(claims.marketplaceId);
    if (!marketplace) {
      throw new NotFoundError(`Marketplace ${claims.marketplaceId} not found.`);
    }

    const existing = await repos.cases.findById(marketplace.id, claims.caseId);
    if (!existing) {
      throw new NotFoundError(`Case ${claims.caseId} not found.`);
    }
    if (existing.customerId !== claims.customerId) {
      throw new HttpError(403, 'forbidden', 'Widget token customer mismatch.');
    }

    const result = await ingestEmbedEvidence(repos, marketplace, claims.caseId, {
      type: 'bank_sms',
      text: input.trim(),
    });

    const refund = caseToEmbedPayload(result.case, getMarketplaceNow(marketplace));
    const resolved = result.case.status === 'resolved';
    const lastEvent = result.case.eventLog[result.case.eventLog.length - 1];
    const message = resolved
      ? result.case.plainLanguageSummary
      : lastEvent?.detail || result.evidence.summary;

    return Response.json(
      {
        ok: resolved,
        message,
        refund,
      },
      { status: resolved ? 200 : 400 }
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return Response.json(
        { ok: false, message: err.message, error: { code: err.code, message: err.message } },
        { status: err.status }
      );
    }
    return handleRouteError(err);
  }
}
