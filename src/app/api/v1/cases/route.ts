import type { CaseStatus } from '@/lib/api-types';
import { authenticateMarketplace } from '@/server/auth';
import { createCaseOrReplay, defaultCounterparties } from '@/server/case-service';
import { getMarketplaceNow, refreshCaseOverdue } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, HttpError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { CaseStatusSchema, CreateCaseBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function GET(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const url = new URL(request.url);

    const statusParam = url.searchParams.get('status')?.trim();
    let status: CaseStatus | undefined;
    if (statusParam) {
      const parsedStatus = CaseStatusSchema.safeParse(statusParam);
      if (!parsedStatus.success) {
        throw new HttpError(400, 'bad_request', `Invalid status filter: ${statusParam}`);
      }
      status = parsedStatus.data;
    }

    const customerId = url.searchParams.get('customerId')?.trim() || undefined;
    const sellerId = url.searchParams.get('sellerId')?.trim() || undefined;
    const since = url.searchParams.get('since')?.trim() || undefined;
    if (since && Number.isNaN(Date.parse(since))) {
      throw new HttpError(400, 'bad_request', 'since must be a valid ISO 8601 timestamp.');
    }

    const rawCases = await repos.cases.list({
      marketplaceId: marketplace.id,
      status,
      customerId,
      sellerId,
      since,
    });

    const now = getMarketplaceNow(marketplace);
    const cases = await Promise.all(
      rawCases.map((c) => refreshCaseOverdue(repos, marketplace, c, now))
    );

    return Response.json({
      cases,
      total: cases.length,
      serverTime: now.toISOString(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const body = await parseJson(request, CreateCaseBodySchema);

    if (body.marketplaceId && body.marketplaceId !== marketplace.id) {
      throw new HttpError(403, 'forbidden', 'marketplaceId does not match authenticated marketplace.');
    }

    const order = await repos.orders.findById(marketplace.id, body.orderId);
    const sellerName = body.sellerName ?? order?.sellerName ?? 'Merchant';

    const { case: saved, created } = await createCaseOrReplay(repos, marketplace, {
      orderId: body.orderId,
      marketplaceId: marketplace.id,
      customerId: body.customerId ?? order?.customerId ?? `CUST-${body.orderId}`,
      customerName: body.customerName ?? order?.customerName ?? 'Shopper',
      customerEmail: body.customerEmail ?? order?.customerEmail,
      sellerId: body.sellerId ?? order?.sellerId ?? 'SELL-DEFAULT',
      sellerName,
      productId: body.productId ?? order?.productId ?? `PROD-${body.orderId}`,
      itemName: body.itemName ?? order?.itemName ?? 'Order Item',
      amountInr: body.amountInr ?? order?.amountInr ?? 1,
      paymentMethod: body.paymentMethod ?? order?.paymentMethod ?? 'upi',
      reasonCode: body.reasonCode,
      phase: body.phase,
      breakType: body.breakType,
      signals: body.signals,
      evidenceText: body.initialEvidenceText,
      counterparties:
        body.counterparties ?? defaultCounterparties(marketplace, sellerName, order ?? undefined),
    });

    return Response.json({ case: saved }, { status: created ? 201 : 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}
