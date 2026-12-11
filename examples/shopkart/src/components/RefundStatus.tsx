'use client';

interface RefundStatusProps {
  token?: string | null;
  baseUrl?: string;
  accent?: string;
}

export function RefundStatus({
  token,
  baseUrl = 'http://localhost:3000',
  accent = '#1d4ed8',
}: RefundStatusProps) {
  if (!token) {
    return null;
  }

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const src = `${cleanBase}/embed?token=${encodeURIComponent(token)}&accent=${encodeURIComponent(accent)}`;

  return (
    <iframe
      src={src}
      title="Refund status"
      style={{
        width: '100%',
        minHeight: '220px',
        border: 'none',
        borderRadius: '14px',
        background: 'transparent',
      }}
    />
  );
}
