import type { ReactNode } from 'react';

interface Props {
  kind: 'info' | 'warning' | 'error';
  message: string;
  action?: ReactNode;
}

export default function StatusBanner({ kind, message, action }: Props) {
  return (
    <div className={`status-banner status-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span>{message}</span>
      {action}
    </div>
  );
}
