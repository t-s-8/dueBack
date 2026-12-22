import { applyEvidence, confirmCredit, isValidBankUtr } from '@/lib/dueback-engine';
import { authenticateMarketplace, signWidgetToken } from '@/server/auth';
import { createCaseOrReplay, defaultCounterparties, mutateCase } from '@/server/case-service';
import { getMarketplaceNow } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { LegacyRefundBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

/**
 * Legacy ShopKart compatibility endpoint migrated onto repository + pure engine.
 */
export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const body = await parseJson(request, LegacyRefundBodySchema);

    const cleanOrderId = body.orderId.trim().toUpperCase();
    const now = getMarketplaceNow(marketplace);
    const cleanRef = body.bankReference?.trim();

    const [, createdResult] = await Promise.all([
      repos.orders.upsert({
        id: cleanOrderId,
        marketplaceId: marketplace.id,
        customerId: `CUST-${cleanOrderId}`,
        customerName: 'ShopKart Customer',
        sellerId: 'SELL-SHOPKART',
        sellerName: marketplace.name,
        productId: `PROD-${cleanOrderId}`,
        itemName: `Order ${cleanOrderId}`,
        amountInr: Math.round(body.amount),
        paymentMethod: 'upi',
        status: 'refund_initiated',
        placedAt: now.toISOString(),
      }),
      createCaseOrReplay(repos, marketplace, {
        orderId: cleanOrderId,
        marketplaceId: marketplace.id,
        customerId: `CUST-${cleanOrderId}`,
        customerName: 'ShopKart Customer',
        sellerId: 'SELL-SHOPKART',
        sellerName: marketplace.name,
        productId: `PROD-${cleanOrderId}`,
        itemName: `Order ${cleanOrderId}`,
        amountInr: Math.round(body.amount),
        paymentMethod: 'upi',
        reasonCode: 'not_received',
        phase: 'refund',
        breakType: cleanRef && !isValidBankUtr(cleanRef) ? 'paid_not_credited' : 'none',
        counterparties: defaultCounterparties(marketplace, marketplace.name),
      }),
    ]);
    const { case: initialCase, created } = createdResult;

    let activeCase = initialCase;
    if (cleanRef && activeCase.status !== 'resolved') {
      activeCase = await mutateCase(repos, marketplace, activeCase.id, activeCase.version, (cur, t) => {
        if (isValidBankUtr(cleanRef)) {
          const confirmed = confirmCredit(cur, { utr: cleanRef, actor: 'gateway_mock' }, t);
          if (confirmed.ok) {
            return { nextCase: confirmed.case, events: confirmed.events };
          }
        }
        const evOutcome = applyEvidence(
          cur,
          {
            type: 'bank_sms',
            sourceLabel: 'Legacy Refund Webhook',
            extractedRef: cleanRef,
            extractedAmountInr: Math.round(body.amount),
            direction: 'unknown',
          },
          t
        );
        return { nextCase: evOutcome.case, events: evOutcome.events };
      });
    }

    const { token, expiresAt } = await signWidgetToken({
      caseId: activeCase.id,
      customerId: activeCase.customerId,
      marketplaceId: marketplace.id,
    });

    return Response.json(
      {
        ok: true,
        updated: !created,
        refund: {
          id: activeCase.id,
          orderId: activeCase.orderId,
          amount: activeCase.amountInr,
          status: body.status.trim(),
          ...(cleanRef ? { bankReference: cleanRef } : {}),
          createdAt: activeCase.createdAt,
          updatedAt: activeCase.updatedAt,
        },
        totalInMemory: 1,
        token,
        expiresAt,
        embedUrl: `/embed?token=${encodeURIComponent(token)}`,
      },
      { status: created ? 201 : 200 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
