import { CheckCircle2, Clock, Ban, PauseCircle } from 'lucide-react';

export type BadgeColor = 'green' | 'yellow' | 'red' | 'gray';

export function StatusBadge({
  color,
  label,
}: {
  color: BadgeColor;
  label: string;
}) {
  const styles: Record<BadgeColor, string> = {
    green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    yellow: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-red-50 text-red-800 border-red-200',
    gray: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  const Icon =
    color === 'green'
      ? CheckCircle2
      : color === 'yellow'
      ? Clock
      : color === 'red'
      ? Ban
      : PauseCircle;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${styles[color]}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
