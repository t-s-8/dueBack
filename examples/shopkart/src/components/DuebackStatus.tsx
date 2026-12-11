'use client';

interface DuebackStatusProps {
  token?: string | null;
  baseUrl?: string;
  accent?: string;
}

export function DuebackStatus({
  token,
  baseUrl = 'http://localhost:3000',
  accent = '#1d4ed8',
}: DuebackStatusProps) {
  if (!token) {
    return null;
  }

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const src = `${cleanBase}/embed?token=${encodeURIComponent(token)}&accent=${encodeURIComponent(accent)}`;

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
