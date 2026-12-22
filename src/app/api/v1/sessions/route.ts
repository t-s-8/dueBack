import { authenticateMarketplace, signWidgetToken } from '@/server/auth';
import { loadCaseWithOverdueRefresh } from '@/server/case-service';
import { getMarketplaceNow, refreshCaseOverdue } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, HttpError, parseJson } from '@/server/http';
import { getRepos, NotFoundError } from '@/server/repos';
import { SessionAliasBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

/**
 * Alias of POST /api/v1/widget-token supporting both { caseId } and legacy ShopKart { orderId }.
 */
export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const body = await parseJson(request, SessionAliasBodySchema);

    let targetCase = body.caseId
      ? await loadCaseWithOverdueRefresh(repos, marketplace, body.caseId)
      : null;

    if (!targetCase && body.orderId) {
      const byOrder = await repos.cases.findByOrderId(marketplace.id, body.orderId);
      if (!byOrder) {
        throw new NotFoundError(`No case found for order ${body.orderId}.`);
      }
      targetCase = await refreshCaseOverdue(
        repos,
        marketplace,
        byOrder,
        getMarketplaceNow(marketplace)
      );
    }

    if (!targetCase) {
      throw new NotFoundError('Case not found.');
    }

    if (body.customerId && targetCase.customerId !== body.customerId) {
      throw new HttpError(
        403,
        'forbidden',
        'customerId does not match the customer on this case.'
      );
    }

    const { token, expiresAt } = await signWidgetToken({
      caseId: targetCase.id,
      customerId: targetCase.customerId,
      marketplaceId: marketplace.id,
    });

    return Response.json(
      {
        ok: true,
        orderId: targetCase.orderId,
        caseId: targetCase.id,
        token,
        expiresAt,
        embedUrl: `/embed?token=${encodeURIComponent(token)}`,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
