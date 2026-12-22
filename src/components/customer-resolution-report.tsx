'use client';

import type { CustomerResolutionReport, IssueOriginKey } from '@/lib/resolution-calendar';

function originStyle(origin: IssueOriginKey): {
  color: string;
  bg: string;
  border: string;
} {
  if (origin === 'resolved') {
    return {
      color: 'var(--sage)',
      bg: 'var(--sage-soft)',
      border: 'rgba(42, 107, 79, 0.28)',
    };
  }
  if (origin === 'seller_issue' || origin === 'ecom_issue') {
    return {
      color: 'var(--amber)',
      bg: 'var(--amber-soft)',
      border: 'rgba(166, 106, 31, 0.28)',
    };
  }
  return {
    color: 'var(--accent-ink)',
    bg: 'var(--accent-soft)',
    border: 'var(--accent-border)',
  };
}

function formatReportTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Live';
  return new Date(ts).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function CustomerResolutionPanel({
  report,
  compact = false,
}: {
  report: CustomerResolutionReport;
  compact?: boolean;
}) {
  const badgeStyle = originStyle(report.issueOrigin);

  return (
    <div className={compact ? 'pt-4 border-t border-[var(--line)] space-y-3.5' : 'space-y-5'}>
      {/* 1. Real-time Fault Classification */}
      <div className="rounded-xl p-3.5 bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
            Real-time fault report · {formatReportTime(report.reportGeneratedAt)}
          </span>
          <span
            className="inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[10px] font-medium border"
            style={{
              color: badgeStyle.color,
              background: badgeStyle.bg,
              borderColor: badgeStyle.border,
            }}
          >
            {report.issueBadgeLabel}
          </span>
        </div>

        <p className="text-xs font-medium text-[var(--ink)]">{report.responsiblePartyLabel}</p>
        <p className="text-[11px] leading-relaxed text-[var(--ink-2)]">
          {report.diagnosisHeadline}
        </p>

        {/* 4-Category Matrix (E-com / Seller / Gateway / Bank) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
          {report.contactRoutes
            .filter((r) => r.id !== 'nch')
            .map((route) => (
              <div
                key={route.id}
                className="rounded-lg px-2 py-1.5 border text-[10px] font-mono"
                style={
                  route.active
                    ? {
                        background: badgeStyle.bg,
                        borderColor: badgeStyle.border,
                        color: badgeStyle.color,
                      }
                    : {
                        background: 'var(--surface)',
                        borderColor: 'var(--line)',
                        color: 'var(--ink-3)',
                      }
                }
              >
                <div className="font-medium truncate">{route.label}</div>
                <div className="truncate opacity-80">
                  {route.active ? 'Active point' : 'Checked'}
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* 2. Dynamic Calendar & Department Holiday Resolution Estimate */}
      <div className="rounded-xl p-3.5 bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
            Expected resolution (calendar &amp; holiday adjusted)
          </span>
          <span className="font-mono text-[10px] text-[var(--ink-2)]">
            {report.calendarEta.paymentMethod.toUpperCase()}
          </span>
        </div>

        <p className="text-xs font-medium text-[var(--ink)]">
          {report.calendarEta.expectedResolutionLabel}
        </p>

        <p
          className="text-[11px] font-mono"
          style={{
            color: report.calendarEta.isHolidayOrWeekendToday
              ? 'var(--amber)'
              : 'var(--ink-2)',
          }}
        >
          {report.calendarEta.todayStatusLabel}
        </p>

        {report.calendarEta.skippedHolidays.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {report.calendarEta.skippedHolidays.map((skip) => (
              <span
                key={skip.dateIso}
                className="inline-flex items-center px-2 py-0.5 rounded bg-[var(--amber-soft)] border border-[rgba(166,106,31,0.25)] font-mono text-[10px] text-[var(--amber)]"
              >
                Skips {skip.displayDate}: {skip.label}
              </span>
            ))}
          </div>
        )}

        {report.calendarEta.workStepsRemaining.length > 0 && (
          <div className="pt-1 space-y-1">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)]">
              Work required ({report.calendarEta.workStepsRemaining.length})
            </p>
            <ol className="space-y-1 text-[11px] text-[var(--ink-2)] list-decimal list-inside">
              {report.calendarEta.workStepsRemaining.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {/* 3. Where to Contact & National Consumer Helpline (NCH 1915) */}
      <div className="rounded-xl p-3.5 bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
            Where to contact &amp; escalation path
          </span>
          {report.nchEscalation.recommendedNow && (
            <span className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[10px] bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-ink)]">
              NCH 1915 Ready
            </span>
          )}
        </div>
        <p className="text-xs font-medium text-[var(--ink)]">{report.whereToContactHeadline}</p>
        <p className="text-[11px] text-[var(--ink-2)] leading-relaxed">
          {report.nchEscalation.department}: dial{' '}
          <span className="font-mono text-[var(--ink)]">{report.nchEscalation.helpline}</span> or{' '}
          <span className="font-mono text-[var(--ink)]">consumerhelpline.gov.in</span>.{' '}
          {report.nchEscalation.summary}
        </p>
      </div>

      {/* 4. Actions Performed on Your Behalf */}
      <div className="rounded-xl p-3.5 bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
          Handled automatically on your behalf
        </p>
        <ul className="space-y-1.5 text-[11px]">
          {report.automatedActions.map((act) => (
            <li key={act.id} className="flex items-start gap-2">
              <span
                className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                style={{
                  background:
                    act.status === 'done'
                      ? 'var(--sage)'
                      : act.status === 'in_progress'
                        ? 'var(--amber)'
                        : 'var(--slate)',
                }}
                aria-hidden="true"
              />
              <div>
                <span className="font-medium text-[var(--ink)]">{act.label}</span>
                <span className="text-[var(--ink-2)]"> — {act.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
