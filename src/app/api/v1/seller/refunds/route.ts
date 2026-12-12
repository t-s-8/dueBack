import { authenticateMarketplace, resolveDefaultMarketplace } from '@/server/auth';
import { mutateCase } from '@/server/case-service';
import { getMarketplaceNow, refreshCaseOverdue } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, HttpError } from '@/server/http';
import { applySellerBankReferenceToCase, caseToEmbedPayload } from '@/server/refund-views';
import { getRepos, type MarketplaceRecord, type RepoBundle } from '@/server/repos';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

async function resolveSellerMarketplace(
  request: Request,
  repos: RepoBundle
): Promise<MarketplaceRecord> {
  const hasApiHeader =
    Boolean(request.headers.get('x-dueback-key')?.trim()) ||
    /^Bearer\s+.+$/i.test(request.headers.get('authorization')?.trim() ?? '');

  if (hasApiHeader) {
    return authenticateMarketplace(request, repos);
  }
  return resolveDefaultMarketplace(repos);
}

export async function GET(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await resolveSellerMarketplace(request, repos);
    const now = getMarketplaceNow(marketplace);

    const existingCases = await repos.cases.list({ marketplaceId: marketplace.id });
    const refreshed = await Promise.all(
      existingCases.map((c) => refreshCaseOverdue(repos, marketplace, c, now))
    );

    const refunds = refreshed
      .slice()
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map(caseToEmbedPayload);

    return Response.json(
      { ok: true, refunds },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return handleRouteError(err);
  }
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

  const { orderId, bankReference } = body as Record<string, unknown>;
  if (typeof orderId !== 'string' || !orderId.trim()) {
    return Response.json({ ok: false, message: 'orderId is required.' }, { status: 400 });
  }
  if (typeof bankReference !== 'string' || !bankReference.trim()) {
    return Response.json(
      { ok: false, message: 'Please enter a bank reference (UTR or RRN).' },
      { status: 400 }
    );
  }

  try {
    const repos = getRepos();
    const marketplace = await resolveSellerMarketplace(request, repos);
    const rawOrderId = orderId.trim();
    const found =
      (await repos.cases.findByOrderId(marketplace.id, rawOrderId.toUpperCase())) ??
      (await repos.cases.findByOrderId(marketplace.id, rawOrderId));

    if (!found) {
      return Response.json(
        { ok: false, message: `No refund found for order ${rawOrderId}.` },
        { status: 404 }
      );
    }

    const updated = await mutateCase(
      repos,
      marketplace,
      found.id,
      found.version,
      (cur, now) => {
        if (cur.status === 'closed_unresolved') {
          throw new HttpError(
            409,
            'conflict',
            `Case ${cur.id} is closed and cannot accept a seller reference.`
          );
        }
        return applySellerBankReferenceToCase(cur, bankReference, now);
      }
    );

    return Response.json({ ok: true, refund: caseToEmbedPayload(updated) });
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
