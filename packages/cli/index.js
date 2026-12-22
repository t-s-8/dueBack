#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');

function parseArgs(argv) {
  const opts = { yes: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--yes' || arg === '-y') {
      opts.yes = true;
    } else if (arg.startsWith('--url=')) {
      opts.url = arg.slice('--url='.length);
    } else if (arg === '--url' && argv[i + 1]) {
      opts.url = argv[++i];
    } else if (arg.startsWith('--secret=')) {
      opts.secret = arg.slice('--secret='.length);
    } else if (arg === '--secret' && argv[i + 1]) {
      opts.secret = argv[++i];
    } else if (arg.startsWith('--accent=')) {
      opts.accent = arg.slice('--accent='.length);
    } else if (arg === '--accent' && argv[i + 1]) {
      opts.accent = argv[++i];
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    }
  }
  return { command: positional[0], opts };
}

function detectNextAppRouter(cwd) {
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return { ok: false, reason: 'No package.json found in this folder.' };
  }

  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch {
    return { ok: false, reason: 'Could not read package.json as valid JSON.' };
  }

  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  if (!deps.next) {
    return { ok: false, reason: 'This project does not list "next" in package.json.' };
  }

  const srcApp = path.join(cwd, 'src', 'app');
  const rootApp = path.join(cwd, 'app');

  if (fs.existsSync(srcApp) && fs.statSync(srcApp).isDirectory()) {
    return { ok: true, baseDir: 'src', appDir: path.join('src', 'app') };
  }
  if (fs.existsSync(rootApp) && fs.statSync(rootApp).isDirectory()) {
    return { ok: true, baseDir: '.', appDir: 'app' };
  }

  return {
    ok: false,
    reason: 'No "app/" or "src/app/" directory found. Dueback requires Next.js App Router.',
  };
}

function buildCancelRouteContent() {
  return `export async function POST(request: Request) {
  const duebackUrl = (process.env.DUEBACK_URL || 'http://localhost:3000').replace(/\\/+$/, '');
  const secret = process.env.DUEBACK_SECRET;

  if (!secret) {
    return Response.json(
      { ok: false, error: 'DUEBACK_SECRET is not configured in .env.local.' },
      { status: 500 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object') {
    return Response.json({ ok: false, error: 'Body must be a JSON object.' }, { status: 400 });
  }

  const { orderId, amount } = body as Record<string, unknown>;
  if (typeof orderId !== 'string' || !orderId.trim()) {
    return Response.json({ ok: false, error: 'orderId is required.' }, { status: 400 });
  }
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return Response.json({ ok: false, error: 'amount must be a positive number.' }, { status: 400 });
  }

  try {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: \`Bearer \${secret}\`,
    };

    const refundRes = await fetch(\`\${duebackUrl}/api/v1/refunds\`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        orderId: orderId.trim(),
        amount,
        status: 'initiated',
      }),
    });

    if (!refundRes.ok) {
      return Response.json(
        { ok: false, error: \`Dueback refunds endpoint returned \${refundRes.status}\` },
        { status: 502 }
      );
    }

    const sessionRes = await fetch(\`\${duebackUrl}/api/v1/sessions\`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ orderId: orderId.trim() }),
    });

    if (!sessionRes.ok) {
      return Response.json(
        { ok: false, error: \`Dueback sessions endpoint returned \${sessionRes.status}\` },
        { status: 502 }
      );
    }

    const sessionData = (await sessionRes.json()) as { token?: string; embedUrl?: string };
    if (!sessionData.token) {
      return Response.json(
        { ok: false, error: 'Dueback did not return a session token.' },
        { status: 502 }
      );
    }

    return Response.json({
      ok: true,
      token: sessionData.token,
      embedUrl: sessionData.embedUrl,
    });
  } catch {
    return Response.json(
      { ok: false, error: 'Dueback server is unreachable.' },
      { status: 200 }
    );
  }
}
`;
}

function buildDuebackStatusComponent(defaultUrl, defaultAccent) {
  return `'use client';

interface DuebackStatusProps {
  token?: string | null;
  baseUrl?: string;
  accent?: string;
}

export function DuebackStatus({
  token,
  baseUrl = '${defaultUrl}',
  accent = '${defaultAccent}',
}: DuebackStatusProps) {
  if (!token) {
    return null;
  }

  const cleanBase = baseUrl.replace(/\\/+$/, '');
  const src = \`\${cleanBase}/embed?token=\${encodeURIComponent(token)}&accent=\${encodeURIComponent(accent)}\`;

  return (
    <iframe
      src={src}
      title="Dueback refund tracker"
      style={{
        width: '100%',
        minHeight: '230px',
        border: 'none',
        borderRadius: '14px',
        background: 'transparent',
      }}
    />
  );
}
`;
}

async function main() {
  const { command, opts } = parseArgs(process.argv.slice(2));
  if (command !== 'init') {
    console.error('Usage: dueback init [--url=...] [--secret=...] [--accent=...] [--yes]');
    console.error('Example: node ../../packages/cli/index.js init');
    process.exit(1);
  }

  const cwd = process.cwd();
  const check = detectNextAppRouter(cwd);
  if (!check.ok) {
    console.error(`Error: ${check.reason}`);
    process.exit(1);
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  try {
    const duebackUrl = (
      opts.url ??
      ((await rl.question('Dueback URL (default http://localhost:3000): ')).trim() ||
        'http://localhost:3000')
    ).replace(/\/+$/, '');

    let secret = opts.secret;
    if (!secret) {
      secret = (await rl.question('Dueback secret key: ')).trim();
    }
    if (!secret) {
      console.error('Error: A secret key is required.');
      process.exit(1);
    }

    const accent =
      opts.accent ??
      ((await rl.question('Accent colour (default #1d4ed8): ')).trim() || '#1d4ed8');

    const envRel = '.env.local';
    const routeRel = path.join(check.appDir, 'api', 'dueback', 'cancel', 'route.ts');
    const compRel = path.join(check.baseDir, 'components', 'DuebackStatus.tsx');

    const envPath = path.join(cwd, envRel);
    const existingEnv = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    const hasUrl = /^DUEBACK_URL=/m.test(existingEnv);
    const hasSecret = /^DUEBACK_SECRET=/m.test(existingEnv);

    const planned = [];
    if (!hasUrl || !hasSecret) {
      planned.push({
        rel: envRel,
        action: fs.existsSync(envPath) ? 'update (add missing keys)' : 'create',
      });
    }
    if (!fs.existsSync(path.join(cwd, routeRel))) {
      planned.push({ rel: routeRel, action: 'create' });
    }
    if (!fs.existsSync(path.join(cwd, compRel))) {
      planned.push({ rel: compRel, action: 'create' });
    }

    if (planned.length === 0) {
      console.log('All Dueback integration files are already present. Nothing to change.');
      return;
    }

    console.log('\nDueback init — files to create or update:');
    for (const item of planned) {
      console.log(`  - ${item.rel} (${item.action})`);
    }

    let confirmed = opts.yes;
    if (!confirmed) {
      const answer = (await rl.question('\nProceed? (yes/no): ')).trim().toLowerCase();
      confirmed = answer === 'yes' || answer === 'y';
    }

    if (!confirmed) {
      console.log('Cancelled. No files were written.');
      return;
    }

    if (!hasUrl || !hasSecret) {
      const lines = [];
      if (!hasUrl) lines.push(`DUEBACK_URL=${duebackUrl}`);
      if (!hasSecret) lines.push(`DUEBACK_SECRET=${secret}`);
      const prefix = existingEnv && !existingEnv.endsWith('\n') ? '\n' : '';
      fs.writeFileSync(envPath, `${existingEnv}${prefix}${lines.join('\n')}\n`, 'utf8');
    }

    const routePath = path.join(cwd, routeRel);
    if (!fs.existsSync(routePath)) {
      fs.mkdirSync(path.dirname(routePath), { recursive: true });
      fs.writeFileSync(routePath, buildCancelRouteContent(), 'utf8');
    }

    const compPath = path.join(cwd, compRel);
    if (!fs.existsSync(compPath)) {
      fs.mkdirSync(path.dirname(compPath), { recursive: true });
      fs.writeFileSync(compPath, buildDuebackStatusComponent(duebackUrl, accent), 'utf8');
    }

    console.log('\nDone. Created/updated:');
    for (const item of planned) {
      console.log(`  - ${item.rel}`);
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('Unexpected error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
