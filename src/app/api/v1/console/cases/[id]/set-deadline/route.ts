import type { Case, CaseEvent } from '@/lib/api-types';
import { authenticateConsole } from '@/server/auth';
import { mutateCase } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, HttpError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { ConsoleSetDeadlineBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);
    const { id } = await context.params;
    const body = await parseJson(request, ConsoleSetDeadlineBodySchema);

    if (body.deadlineAt !== null && Number.isNaN(Date.parse(body.deadlineAt))) {
      throw new HttpError(400, 'bad_request', 'deadlineAt must be a valid ISO 8601 timestamp or null.');
    }

    const saved = await mutateCase(repos, marketplace, id, body.expectedVersion, (cur, now) => {
      if (cur.status === 'resolved' || cur.status === 'closed_unresolved') {
        throw new HttpError(409, 'conflict', `Case ${cur.id} is already closed.`);
      }

      const seq = cur.eventLog.length + 1;
      const ev: CaseEvent = {
        id: `LOG-${now.getTime()}-${seq}`,
        caseId: cur.id,
        seq,
        timestamp: now.toISOString(),
        actor: 'support_agent',
        action: 'Demo Deadline Updated',
        detail: body.reason?.trim()
          ? `${body.reason.trim()} (deadlineAt=${String(body.deadlineAt)})`
          : `Deadline updated to ${String(body.deadlineAt)}.`,
        ruleId: cur.ruleMatch.ruleId,
      };

      const nextOverdue =
        body.deadlineAt !== null && now.getTime() >= Date.parse(body.deadlineAt);

      const nextCase: Case = {
        ...cur,
        deadlineAt: body.deadlineAt,
        overdue: nextOverdue,
        version: cur.version + 1,
        updatedAt: now.toISOString(),
        escalation: {
          ...cur.escalation,
          deadlineLabel: body.deadlineAt
            ? nextOverdue
              ? 'Demo deadline elapsed'
              : `Demo deadline set (${body.deadlineAt})`
            : 'No demo deadline set',
        },
        eventLog: [...cur.eventLog, ev],
      };

      return { nextCase, events: [ev] };
    });

    return Response.json({ case: saved });
  } catch (err) {
    return handleRouteError(err);
  }
}
