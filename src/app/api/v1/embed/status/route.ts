import { verifyWidgetTokenFromValue } from '@/server/auth';
import { loadCaseWithOverdueRefresh } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, HttpError } from '@/server/http';
import { caseToEmbedPayload } from '@/server/refund-views';
import { getRepos, NotFoundError } from '@/server/repos';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

function extractTokenFromRequest(request: Request): string {
  const auth = request.headers.get('authorization')?.trim() ?? '';
  const bearerMatch = auth.match(/^Bearer\s+(.+)$/i);
  if (bearerMatch?.[1]?.trim()) {
    return bearerMatch[1].trim();
  }
  const { searchParams } = new URL(request.url);
  return searchParams.get('token')?.trim() ?? '';
}

export async function GET(request: Request) {
  const rawToken = extractTokenFromRequest(request);
  if (!rawToken) {
    return Response.json(
      { ok: false, reason: 'Missing session token.' },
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

    const found = await loadCaseWithOverdueRefresh(repos, marketplace, claims.caseId);
    if (found.customerId !== claims.customerId) {
      throw new HttpError(403, 'forbidden', 'Widget token customer mismatch.');
    }

    return Response.json(
      {
        ok: true,
        orderId: found.orderId,
        refund: caseToEmbedPayload(found),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof HttpError && err.status === 401) {
      return Response.json({ ok: false, reason: err.message }, { status: 401 });
    }
    return handleRouteError(err);
  }
}
