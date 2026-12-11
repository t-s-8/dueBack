import type { Case, CaseEvent } from '@/lib/api-types';
import { authenticateConsole } from '@/server/auth';
import { mutateCase } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, HttpError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { ConsoleRequestEvidenceBodySchema } from '@/server/schemas';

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
    const body = await parseJson(request, ConsoleRequestEvidenceBodySchema);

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
        action: `Evidence Requested (${body.evidenceType})`,
        detail: body.promptNote,
        ruleId: cur.ruleMatch.ruleId,
        metadata: { evidenceType: body.evidenceType },
      };

      const nextCase: Case = {
        ...cur,
        version: cur.version + 1,
        updatedAt: now.toISOString(),
        plainLanguageSummary: `${cur.plainLanguageSummary} Requested ${body.evidenceType}: ${body.promptNote}`,
        eventLog: [...cur.eventLog, ev],
      };

      return { nextCase, events: [ev] };
    });

    return Response.json({ case: saved });
  } catch (err) {
    return handleRouteError(err);
  }
}
