import { describe, expect, it } from 'vitest';
import { createCase, escalate } from '@/lib/dueback-engine';
import { buildCustomerResolutionReport, inspectCalendarDay } from '@/lib/resolution-calendar';

const SAMPLE_COUNTERPARTIES = {
  marketplace: { id: 'bazaarnorth', name: 'BazaarNorth', isSimulated: false },
  seller: { id: 'SELL-1', name: 'Kaveri Studio', isSimulated: false },
  gateway: { name: 'PayBridge Rail (Simulated)', isSimulated: true },
  acquiringBank: { name: 'Indus Merchant Bank (Simulated)', isSimulated: true },
  issuingBank: { name: 'Deccan Citizen Bank (Simulated)', isSimulated: true },
};

describe('resolution-calendar & customer fault/contact report', () => {
  it('flags 2nd Saturday and Sunday as RBI bank & department non-working days', () => {
    // 2026-12-12 is 2nd Saturday of December 2026 in IST
    const secondSat = new Date('2026-12-12T06:00:00.000Z');
    const satCheck = inspectCalendarDay(secondSat);
    expect(satCheck.working).toBe(false);
    expect(satCheck.skip?.kind).toBe('second_fourth_saturday');
    expect(satCheck.skip?.label).toContain('2nd Saturday');

    // 2026-12-13 is Sunday
    const sunday = new Date('2026-12-13T06:00:00.000Z');
    const sunCheck = inspectCalendarDay(sunday);
    expect(sunCheck.working).toBe(false);
    expect(sunCheck.skip?.kind).toBe('sunday');

    // 2026-12-14 is Monday (working day)
    const monday = new Date('2026-12-14T06:00:00.000Z');
    expect(inspectCalendarDay(monday).working).toBe(true);

    // 2026-12-25 is Christmas (bank & dept holiday)
    const xmas = new Date('2026-12-25T06:00:00.000Z');
    const xmasCheck = inspectCalendarDay(xmas);
    expect(xmasCheck.working).toBe(false);
    expect(xmasCheck.skip?.kind).toBe('bank_dept_holiday');
  });

  it('skips 2nd Saturday & Sunday dynamically when computing expected resolution date', () => {
    const saturdayNow = new Date('2026-12-12T06:00:00.000Z');
    const created = createCase(
      {
        orderId: 'ORD-CAL-1',
        marketplaceId: 'bazaarnorth',
        customerId: 'CUST-1',
        customerName: 'Asha',
        sellerId: 'SELL-1',
        sellerName: 'Kaveri Studio',
        productId: 'PROD-1',
        itemName: 'Earbuds',
        amountInr: 4999,
        paymentMethod: 'upi', // 2 working days
        reasonCode: 'defective',
        phase: 'refund',
        counterparties: SAMPLE_COUNTERPARTIES,
      },
      saturdayNow
    );

    const report = buildCustomerResolutionReport(created.case, saturdayNow);
    expect(report.issueOrigin).toBe('seller_issue');
    expect(report.calendarEta.isHolidayOrWeekendToday).toBe(true);
    expect(report.calendarEta.remainingWorkingDays).toBe(2);
    // Skips Dec 12 (2nd Sat) and Dec 13 (Sun) -> 2 working days lands on Dec 15 (Tue)
    expect(report.calendarEta.expectedResolutionAt?.startsWith('2026-12-15')).toBe(true);
    expect(report.calendarEta.skippedHolidays.length).toBeGreaterThanOrEqual(2);
    expect(report.automatedActions.some((a) => a.label.includes('NCH'))).toBe(true);
  });

  it('skips custom department holidays when configured', () => {
    const monNow = new Date('2026-12-14T06:00:00.000Z');
    const created = createCase(
      {
        orderId: 'ORD-CAL-2',
        marketplaceId: 'bazaarnorth',
        customerId: 'CUST-1',
        customerName: 'Asha',
        sellerId: 'SELL-1',
        sellerName: 'Kaveri Studio',
        productId: 'PROD-1',
        itemName: 'Speaker',
        amountInr: 1999,
        paymentMethod: 'wallet', // 1 working day
        reasonCode: 'not_received',
        phase: 'refund',
        counterparties: SAMPLE_COUNTERPARTIES,
      },
      monNow
    );

    const report = buildCustomerResolutionReport(created.case, monNow, {
      extraHolidays: [{ dateIso: '2026-12-15', label: 'State Clearing Department Holiday' }],
    });
    expect(report.calendarEta.skippedHolidays.some((h) => h.dateIso === '2026-12-15')).toBe(true);
    expect(report.calendarEta.expectedResolutionAt?.startsWith('2026-12-16')).toBe(true);
  });

  it('classifies gateway, bank, and NCH 1915 escalation readiness accurately', () => {
    const now = new Date('2026-12-14T06:00:00.000Z');
    const gwCase = createCase(
      {
        orderId: 'ORD-GW-1',
        marketplaceId: 'bazaarnorth',
        customerId: 'CUST-1',
        customerName: 'Asha',
        sellerId: 'SELL-1',
        sellerName: 'Kaveri Studio',
        productId: 'PROD-1',
        itemName: 'Monitor',
        amountInr: 9999,
        paymentMethod: 'card',
        reasonCode: 'not_received',
        phase: 'refund',
        breakType: 'stuck_settlement',
        counterparties: SAMPLE_COUNTERPARTIES,
      },
      now
    );

    const escalated = escalate(gwCase.case, {}, now);
    const gwReport = buildCustomerResolutionReport(escalated.case, now);
    expect(gwReport.issueOrigin).toBe('gateway_issue');
    expect(gwReport.issueBadgeLabel).toBe('Payment Gateway Issue');
    expect(gwReport.nchEscalation.recommendedNow).toBe(true);
    expect(gwReport.nchEscalation.helpline).toBe('1915');

    const bankCase = createCase(
      {
        orderId: 'ORD-BNK-1',
        marketplaceId: 'bazaarnorth',
        customerId: 'CUST-1',
        customerName: 'Asha',
        sellerId: 'SELL-1',
        sellerName: 'Kaveri Studio',
        productId: 'PROD-1',
        itemName: 'Keyboard',
        amountInr: 3499,
        paymentMethod: 'upi',
        reasonCode: 'not_received',
        phase: 'refund',
        breakType: 'paid_not_credited',
        counterparties: SAMPLE_COUNTERPARTIES,
      },
      now
    );
    const bankReport = buildCustomerResolutionReport(bankCase.case, now);
    expect(bankReport.issueOrigin).toBe('bank_issue');
    expect(bankReport.issueBadgeLabel).toBe('Bank Issue');
    expect(bankReport.contactRoutes.find((r) => r.id === 'bank')?.active).toBe(true);
  });
});
