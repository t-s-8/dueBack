import type { Case, CaseBreakType, PaymentMethod } from './api-types';
import { formatInr, PARTY_META, toCase, type PartyId, type RefundCase } from './dueback-engine';

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type IssueOriginKey =
  | 'ecom_issue'
  | 'seller_issue'
  | 'gateway_issue'
  | 'bank_issue'
  | 'manual_review'
  | 'resolved';

export interface CalendarHolidaySkip {
  dateIso: string;
  displayDate: string;
  label: string;
  kind: 'sunday' | 'second_fourth_saturday' | 'bank_dept_holiday';
}

export interface AutomatedCustomerAction {
  id: string;
  label: string;
  status: 'done' | 'in_progress' | 'scheduled';
  detail: string;
  at?: string;
}

export interface ContactRoute {
  id: 'ecom' | 'seller' | 'gateway' | 'bank' | 'nch';
  label: string;
  entityName: string;
  channelHint: string;
  active: boolean;
}

export interface CustomerResolutionReport {
  reportGeneratedAt: string;
  issueOrigin: IssueOriginKey;
  issueBadgeLabel: string;
  responsiblePartyLabel: string;
  diagnosisHeadline: string;
  whereToContactHeadline: string;
  contactRoutes: ContactRoute[];
  nchEscalation: {
    helpline: string;
    portal: string;
    department: string;
    recommendedNow: boolean;
    summary: string;
  };
  automatedActions: AutomatedCustomerAction[];
  calendarEta: {
    paymentMethod: PaymentMethod;
    baseWorkingDays: number;
    remainingWorkingDays: number;
    remainingWorkingHours: number;
    expectedResolutionAt: string | null;
    expectedResolutionLabel: string;
    todayStatusLabel: string;
    isHolidayOrWeekendToday: boolean;
    skippedHolidays: CalendarHolidaySkip[];
    workRequiredSummary: string;
    workStepsRemaining: string[];
  };
}

export interface HolidayCalendarConfig {
  extraHolidays?: Array<{ dateIso: string; label: string }>;
}

const FIXED_ANNUAL_HOLIDAYS: Record<string, string> = {
  '01-26': 'Republic Day (Bank & Dept Holiday)',
  '05-01': 'Maharashtra Day / RBI Clearing Holiday',
  '08-15': 'Independence Day (Bank & Dept Holiday)',
  '10-02': 'Gandhi Jayanti (Bank & Dept Holiday)',
  '12-25': 'Christmas Day (Bank & Dept Holiday)',
};

const DATED_PUBLIC_HOLIDAYS: Record<string, string> = {
  '2026-10-20': 'Dussehra (Bank & Dept Holiday)',
  '2026-11-08': 'Deepavali (Bank & Dept Holiday)',
  '2026-11-24': 'Guru Nanak Jayanti (Bank & Dept Holiday)',
  '2027-01-01': 'New Year Bank Clearing Holiday',
  '2027-03-23': 'Holi (Bank & Dept Holiday)',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function getIstParts(date: Date) {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const monthIdx = ist.getUTCMonth();
  const day = ist.getUTCDate();
  const weekday = ist.getUTCDay();
  const month = String(monthIdx + 1).padStart(2, '0');
  const dayStr = String(day).padStart(2, '0');
  const dateIso = `${year}-${month}-${dayStr}`;
  const mmdd = `${month}-${dayStr}`;
  const displayDate = `${WEEKDAYS[weekday]}, ${dayStr} ${MONTHS[monthIdx]}`;
  return { year, monthIdx, day, weekday, dateIso, mmdd, displayDate };
}

export function inspectCalendarDay(
  date: Date,
  config?: HolidayCalendarConfig
): { working: boolean; skip: CalendarHolidaySkip | null; displayDate: string } {
  const parts = getIstParts(date);

  const customMatch = config?.extraHolidays?.find((h) => h.dateIso === parts.dateIso);
  if (customMatch) {
    return {
      working: false,
      displayDate: parts.displayDate,
      skip: {
        dateIso: parts.dateIso,
        displayDate: parts.displayDate,
        label: customMatch.label,
        kind: 'bank_dept_holiday',
      },
    };
  }

  const fixedLabel = FIXED_ANNUAL_HOLIDAYS[parts.mmdd] ?? DATED_PUBLIC_HOLIDAYS[parts.dateIso];
  if (fixedLabel) {
    return {
      working: false,
      displayDate: parts.displayDate,
      skip: {
        dateIso: parts.dateIso,
        displayDate: parts.displayDate,
        label: fixedLabel,
        kind: 'bank_dept_holiday',
      },
    };
  }

  if (parts.weekday === 0) {
    return {
      working: false,
      displayDate: parts.displayDate,
      skip: {
        dateIso: parts.dateIso,
        displayDate: parts.displayDate,
        label: 'Sunday (Bank & Dept Closed)',
        kind: 'sunday',
      },
    };
  }

  if (parts.weekday === 6) {
    const nthSaturday = Math.ceil(parts.day / 7);
    if (nthSaturday === 2 || nthSaturday === 4) {
      return {
        working: false,
        displayDate: parts.displayDate,
        skip: {
          dateIso: parts.dateIso,
          displayDate: parts.displayDate,
          label: `${nthSaturday === 2 ? '2nd' : '4th'} Saturday (RBI Bank & Settlement Holiday)`,
          kind: 'second_fourth_saturday',
        },
      };
    }
  }

  return { working: true, skip: null, displayDate: parts.displayDate };
}

function defaultDaysForPaymentMethod(method: PaymentMethod): number {
  switch (method) {
    case 'wallet':
      return 1;
    case 'upi':
      return 2;
    case 'netbanking':
      return 5;
    case 'card':
    case 'cod':
    default:
      return 7;
  }
}

function classifyIssueOrigin(
  c: Case,
  breakType: CaseBreakType,
  holdingParty: PartyId | null
): {
  issueOrigin: IssueOriginKey;
  issueBadgeLabel: string;
  responsiblePartyLabel: string;
  diagnosisHeadline: string;
} {
  if (c.status === 'resolved') {
    return {
      issueOrigin: 'resolved',
      issueBadgeLabel: 'Resolved & Credited',
      responsiblePartyLabel: 'Credit verified on customer ledger',
      diagnosisHeadline: 'Refund credit verified via bank UTR/RRN matching amount.',
    };
  }

  if (c.ruleMatch.unclearReason) {
    return {
      issueOrigin: 'manual_review',
      issueBadgeLabel: 'Manual Review Required',
      responsiblePartyLabel: 'Human Resolution Desk',
      diagnosisHeadline: c.ruleMatch.unclearReason,
    };
  }

  if (holdingParty === 'marketplace') {
    return {
      issueOrigin: 'ecom_issue',
      issueBadgeLabel: 'E-com Issue',
      responsiblePartyLabel: PARTY_META.marketplace.label,
      diagnosisHeadline:
        'Marketplace handoff delayed before reaching the seller/payment rail settlement batch.',
    };
  }

  if (
    holdingParty === 'gateway' ||
    breakType === 'stuck_settlement'
  ) {
    return {
      issueOrigin: 'gateway_issue',
      issueBadgeLabel: 'Payment Gateway Issue',
      responsiblePartyLabel: PARTY_META.gateway.label,
      diagnosisHeadline:
        'Payment gateway settlement batch has held the refund past its expected clearing window.',
    };
  }

  if (
    holdingParty === 'acquiring_bank' ||
    holdingParty === 'issuing_bank' ||
    breakType === 'paid_not_credited' ||
    breakType === 'duplicate_debit'
  ) {
    const partyLabel = holdingParty ? PARTY_META[holdingParty].label : 'Acquiring / Issuing Bank';
    return {
      issueOrigin: 'bank_issue',
      issueBadgeLabel: 'Bank Issue',
      responsiblePartyLabel: partyLabel,
      diagnosisHeadline:
        breakType === 'duplicate_debit'
          ? 'Duplicate capture detected; second debit awaits acquiring/issuing bank reversal.'
          : 'Seller/gateway initiated settlement, but valid credit has not posted at issuing bank.',
    };
  }

  if (holdingParty === 'seller' || breakType === 'no_reference') {
    return {
      issueOrigin: 'seller_issue',
      issueBadgeLabel: 'Seller Issue',
      responsiblePartyLabel: PARTY_META.seller.label,
      diagnosisHeadline:
        'Seller has not provided a valid 12–22 character bank UTR/RRN confirming dispatch.',
    };
  }

  // breakType === 'none' healthy in-progress flow
  if (c.threeStates.processed.done) {
    return {
      issueOrigin: 'bank_issue',
      issueBadgeLabel: 'Bank Clearing (In Progress)',
      responsiblePartyLabel: 'Issuing Bank Settlement Rail',
      diagnosisHeadline:
        'Seller submitted a bank reference; waiting for inward credit confirmation at your bank.',
    };
  }

  return {
    issueOrigin: 'seller_issue',
    issueBadgeLabel: 'Seller / Processing Queue',
    responsiblePartyLabel: c.sellerName || PARTY_META.seller.label,
    diagnosisHeadline:
      'Cancellation recorded; awaiting seller bank reference (UTR/RRN) within the active window.',
  };
}

function buildWorkStepsRemaining(
  c: Case,
  origin: IssueOriginKey
): string[] {
  if (c.status === 'resolved') return [];
  if (origin === 'manual_review') {
    return [
      'Human specialist inspects evidence discrepancy & original order receipt',
      'Reconcile counterparty reference and confirm credit to bank account',
    ];
  }

  const steps: string[] = [];
  if (!c.threeStates.processed.done) {
    steps.push('Seller / gateway dispatches settlement batch and attaches 12–22 char UTR/RRN');
  }
  if (origin === 'gateway_issue') {
    steps.push('Payment gateway releases held settlement batch to acquiring bank');
  }
  if (origin === 'bank_issue' && c.ruleMatch.breakType === 'paid_not_credited') {
    steps.push('Acquiring bank desk reconciles invalid/missing UTR and re-routes credit');
  }
  if (c.overdue || c.status === 'escalated') {
    steps.push('Tracked counterparty nodal escalation (and NCH 1915 dossier if SLA expires)');
  }
  steps.push('Customer issuing bank posts inward credit & bank SMS/UTR confirms match');
  return steps;
}

export function buildCustomerResolutionReport(
  rawCase: Case | RefundCase,
  now: Date = new Date(),
  calendarConfig?: HolidayCalendarConfig
): CustomerResolutionReport {
  const c = toCase(rawCase, now);
  const paymentMethod: PaymentMethod = c.paymentMethod ?? 'upi';
  const breakType: CaseBreakType = c.ruleMatch.breakType;
  const holdingParty = c.ruleMatch.holdingParty ?? null;

  const classification = classifyIssueOrigin(c, breakType, holdingParty);
  const todayInfo = inspectCalendarDay(now, calendarConfig);

  const partyName = (party: PartyId, fallback: string) =>
    c.parties.find((p) => p.party === party)?.name ?? fallback;

  const needsNchNow =
    c.status !== 'resolved' &&
    (c.overdue || c.status === 'escalated' || c.status === 'closed_unresolved');

  const nchEscalation = {
    helpline: '1915',
    portal: 'https://consumerhelpline.gov.in',
    department: 'Department of Consumer Affairs · National Consumer Helpline (NCH)',
    recommendedNow: needsNchNow,
    summary:
      c.status === 'resolved'
        ? 'No regulatory escalation needed — credit confirmed on your account.'
        : needsNchNow
          ? 'SLA breached/escalated: NCH (1915 / consumerhelpline.gov.in) grievance filing packet is ready with your full audit trail.'
          : 'Standby escalation channel: National Consumer Helpline (1915 / consumerhelpline.gov.in) if the deadline passes without credit.',
  };

  const contactRoutes: ContactRoute[] = [
    {
      id: 'ecom',
      label: 'E-com Platform',
      entityName: partyName('marketplace', 'Marketplace Support'),
      channelHint: 'Order cancellation & marketplace grievance desk',
      active: classification.issueOrigin === 'ecom_issue',
    },
    {
      id: 'seller',
      label: 'Seller Desk',
      entityName: partyName('seller', c.sellerName || 'Seller Finance Desk'),
      channelHint: 'Merchant refund initiation & bank UTR dispatch',
      active: classification.issueOrigin === 'seller_issue',
    },
    {
      id: 'gateway',
      label: 'Payment Gateway',
      entityName: partyName('gateway', 'Payment Gateway Rail'),
      channelHint: 'Settlement batch release & rail reconciliation',
      active: classification.issueOrigin === 'gateway_issue',
    },
    {
      id: 'bank',
      label: 'Bank Nodal Desk',
      entityName:
        holdingParty === 'issuing_bank'
          ? partyName('issuing_bank', 'Issuing Bank')
          : partyName('acquiring_bank', 'Acquiring / Issuing Bank'),
      channelHint: 'NPCI UTR/RRN settlement trace & inward account credit',
      active: classification.issueOrigin === 'bank_issue',
    },
    {
      id: 'nch',
      label: 'National Consumer Helpline (NCH)',
      entityName: 'Dept. of Consumer Affairs · Helpline 1915',
      channelHint: 'consumerhelpline.gov.in · Escalation dossier prepared by Dueback',
      active: needsNchNow,
    },
  ];

  const activeContact = contactRoutes.find((r) => r.active && r.id !== 'nch');
  const whereToContactHeadline =
    c.status === 'resolved'
      ? 'No contact needed — refund credit verified.'
      : needsNchNow
        ? `Primary: ${activeContact?.entityName ?? c.escalation.recipientDesk} · Escalate to National Consumer Helpline (1915)`
        : `Handled with ${activeContact?.entityName ?? c.escalation.recipientDesk} (NCH 1915 on standby)`;

  const escalationSent =
    c.status === 'escalated' || Boolean(c.escalation.sentAt) || c.overdue;

  const automatedActions: AutomatedCustomerAction[] = [
    {
      id: 'order-lock',
      label: 'Order & cancellation proof captured',
      status: 'done',
      detail: `Verified ${c.orderId} refund claim for ${formatInr(c.amountInr)} (${paymentMethod.toUpperCase()}).`,
      at: c.createdAt,
    },
    {
      id: 'fault-audit',
      label: '5-party ledger break & fault isolation',
      status: 'done',
      detail: `${classification.issueBadgeLabel}: ${classification.responsiblePartyLabel} (${c.ruleMatch.ruleId}).`,
      at: c.updatedAt,
    },
    {
      id: 'counterparty-escalation',
      label: escalationSent
        ? `Escalated to ${c.escalation.recipientDesk}`
        : `Escalation packet staged for ${c.escalation.recipientDesk}`,
      status:
        c.status === 'resolved' || escalationSent
          ? 'done'
          : 'scheduled',
      detail: escalationSent
        ? `Auto-dispatched demand: ${c.escalation.subject}`
        : `Ready to escalate automatically if bank credit misses the deadline.`,
      at: c.escalation.sentAt,
    },
    {
      id: 'bank-watch',
      label: 'Real-time UTR & bank SMS verification',
      status: c.status === 'resolved' ? 'done' : 'in_progress',
      detail:
        c.status === 'resolved'
          ? 'Deterministic credit check matched valid UTR and exact refund amount.'
          : 'Monitoring seller settlement reference and awaiting matching bank credit SMS.',
    },
    {
      id: 'nch-dossier',
      label: 'National Consumer Helpline (NCH 1915) dossier',
      status:
        c.status === 'resolved'
          ? 'done'
          : needsNchNow
            ? 'in_progress'
            : 'scheduled',
      detail: nchEscalation.summary,
    },
  ];

  // Calendar-aware expected resolution calculation
  const baseWorkingDays =
    typeof c.ruleMatch.deadlineHours === 'number' && c.ruleMatch.deadlineHours > 0
      ? Math.max(1, Math.ceil(c.ruleMatch.deadlineHours / 24))
      : defaultDaysForPaymentMethod(paymentMethod);

  if (c.status === 'resolved') {
    return {
      reportGeneratedAt: now.toISOString(),
      issueOrigin: classification.issueOrigin,
      issueBadgeLabel: classification.issueBadgeLabel,
      responsiblePartyLabel: classification.responsiblePartyLabel,
      diagnosisHeadline: classification.diagnosisHeadline,
      whereToContactHeadline,
      contactRoutes,
      nchEscalation,
      automatedActions,
      calendarEta: {
        paymentMethod,
        baseWorkingDays,
        remainingWorkingDays: 0,
        remainingWorkingHours: 0,
        expectedResolutionAt: c.updatedAt,
        expectedResolutionLabel: 'Resolved & Credited (0 working days remaining)',
        todayStatusLabel: todayInfo.skip
          ? `${todayInfo.displayDate} · ${todayInfo.skip.label}`
          : `${todayInfo.displayDate} · Bank & Dept Working Day`,
        isHolidayOrWeekendToday: !todayInfo.working,
        skippedHolidays: [],
        workRequiredSummary: 'All work completed — credit confirmed on customer account.',
        workStepsRemaining: [],
      },
    };
  }

  // Estimate remaining working days dynamically from status + progress + calendar
  const rawCreatedMs = Date.parse(c.createdAt);
  const createdDate = Number.isNaN(rawCreatedMs) ? now : new Date(rawCreatedMs);

  // Count working days already elapsed between createdDate and now
  let elapsedWorkingDays = 0;
  let cursorMs = createdDate.getTime() + DAY_MS;
  const maxLoopGuard = 30;
  let guard = 0;
  while (cursorMs <= now.getTime() && guard < maxLoopGuard) {
    if (inspectCalendarDay(new Date(cursorMs), calendarConfig).working) {
      elapsedWorkingDays += 1;
    }
    cursorMs += DAY_MS;
    guard += 1;
  }

  let remainingWorkingDays: number;
  if (c.status === 'closed_unresolved') {
    remainingWorkingDays = 3; // Formal NCH/nodal recovery window
  } else if (c.overdue || c.status === 'escalated') {
    remainingWorkingDays = classification.issueOrigin === 'manual_review' ? 2 : 1;
  } else if (c.threeStates.processed.done) {
    remainingWorkingDays = 1;
  } else {
    remainingWorkingDays = Math.max(1, baseWorkingDays - elapsedWorkingDays);
  }

  // Project forward day-by-day skipping Sundays, 2nd/4th Saturdays, & bank/dept holidays
  const skippedHolidays: CalendarHolidaySkip[] = [];
  if (todayInfo.skip) {
    skippedHolidays.push(todayInfo.skip);
  }

  let workingFound = 0;
  let targetDate = new Date(now.getTime());
  for (let offset = 1; offset <= 30 && workingFound < remainingWorkingDays; offset += 1) {
    const candidate = new Date(now.getTime() + offset * DAY_MS);
    const inspected = inspectCalendarDay(candidate, calendarConfig);
    if (inspected.working) {
      workingFound += 1;
      targetDate = candidate;
    } else if (inspected.skip) {
      skippedHolidays.push(inspected.skip);
    }
  }

  const targetParts = getIstParts(targetDate);
  const remainingWorkingHours = remainingWorkingDays * 24;
  const workStepsRemaining = buildWorkStepsRemaining(c, classification.issueOrigin);

  const holidayNote =
    skippedHolidays.length > 0
      ? ` (skips ${skippedHolidays.length} non-working ${skippedHolidays.length === 1 ? 'day' : 'days'})`
      : '';

  const expectedResolutionLabel = c.ruleMatch.unclearReason
    ? `Manual review · Est. ${targetParts.displayDate} (~${remainingWorkingDays} working ${remainingWorkingDays === 1 ? 'day' : 'days'}${holidayNote})`
    : `Est. ${targetParts.displayDate} · ${remainingWorkingDays} working ${remainingWorkingDays === 1 ? 'day' : 'days'} (~${remainingWorkingHours}h work)${holidayNote}`;

  const workRequiredSummary =
    skippedHolidays.length > 0
      ? `${workStepsRemaining.length} steps remaining. Calendar skips ${skippedHolidays
          .map((s) => `${s.displayDate} (${s.label})`)
          .join('; ')}.`
      : `${workStepsRemaining.length} steps remaining on active bank & department working days.`;

  return {
    reportGeneratedAt: now.toISOString(),
    issueOrigin: classification.issueOrigin,
    issueBadgeLabel: classification.issueBadgeLabel,
    responsiblePartyLabel: classification.responsiblePartyLabel,
    diagnosisHeadline: classification.diagnosisHeadline,
    whereToContactHeadline,
    contactRoutes,
    nchEscalation,
    automatedActions,
    calendarEta: {
      paymentMethod,
      baseWorkingDays,
      remainingWorkingDays,
      remainingWorkingHours,
      expectedResolutionAt: targetDate.toISOString(),
      expectedResolutionLabel,
      todayStatusLabel: todayInfo.skip
        ? `${todayInfo.displayDate} · ${todayInfo.skip.label}`
        : `${todayInfo.displayDate} · Bank & Dept Working Day`,
      isHolidayOrWeekendToday: !todayInfo.working,
      skippedHolidays,
      workRequiredSummary,
      workStepsRemaining,
    },
  };
}
