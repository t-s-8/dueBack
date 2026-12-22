'use client';

interface DuebackStatusProps {
  token?: string | null;
  baseUrl?: string;
  accent?: string;
}

function resolveDefaultBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_DUEBACK_URL?.trim();
  if (configured) return configured;
  return process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '';
}

export function DuebackStatus({
  token,
  baseUrl,
  accent = '#1d4ed8',
}: DuebackStatusProps) {
  const resolvedBase = (baseUrl?.trim() || resolveDefaultBaseUrl()).replace(/\/+$/, '');
  if (!token || !resolvedBase) {
    return null;
  }

  const src = `${resolvedBase}/embed?token=${encodeURIComponent(token)}&accent=${encodeURIComponent(accent)}`;

  return (
    <iframe
      src={src}
      title="Dueback refund tracker"
      style={{
        width: '100%',
        height: '780px',
        minHeight: '760px',
        border: 'none',
        borderRadius: '14px',
        background: 'transparent',
      }}
    />
  );
}
