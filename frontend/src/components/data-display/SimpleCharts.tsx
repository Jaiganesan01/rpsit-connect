import { EmptyState } from '@/components/feedback/EmptyState';
import { cn } from '@/lib/cn';

export interface BarDatum {
  key: string;
  label: string;
  value: number;
}

export function HorizontalBarChart({
  data,
  emptyTitle = 'No data available',
  emptyDescription = 'Metrics will populate once live records are returned by the backend.',
  colorClass = 'bg-primary',
  ariaLabel,
}: {
  data: BarDatum[];
  emptyTitle?: string;
  emptyDescription?: string;
  colorClass?: string;
  ariaLabel?: string;
}) {
  if (data.length === 0) {
    return <EmptyState compact title={emptyTitle} description={emptyDescription} />;
  }

  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <ul className="space-y-3" aria-label={ariaLabel}>
      {data.map((item) => {
        const pct = Math.max(0, Math.min(100, (item.value / max) * 100));
        return (
          <li key={item.key} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-text-primary">{item.label}</span>
              <span className="shrink-0 font-mono text-text-secondary tabular-nums">
                {item.value}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-hover">
              <div
                className={cn('h-full rounded-full transition-[width] duration-300', colorClass)}
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export interface TrendPoint {
  label: string;
  primary: number;
  secondary: number;
}

export function MonthlyTrendChart({
  data,
  primaryLabel = 'Submitted',
  secondaryLabel = 'Resolved',
}: {
  data: TrendPoint[];
  primaryLabel?: string;
  secondaryLabel?: string;
}) {
  if (data.length === 0) {
    return (
      <EmptyState
        compact
        title="No trend data available"
        description="Monthly complaint trends appear once backend analytics return time-series records."
      />
    );
  }

  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.primary, d.secondary]),
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-primary" aria-hidden="true" />
          {primaryLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-success" aria-hidden="true" />
          {secondaryLabel}
        </span>
      </div>

      <div className="flex h-44 items-end gap-2 overflow-x-auto pb-1">
        {data.map((point) => {
          const h1 = Math.max(2, (point.primary / maxVal) * 100);
          const h2 = Math.max(2, (point.secondary / maxVal) * 100);
          return (
            <div
              key={point.label}
              className="flex min-w-[44px] flex-1 flex-col items-center gap-1.5"
            >
              <div className="flex h-32 w-full items-end justify-center gap-1">
                <div
                  className="w-3 rounded-t-sm bg-primary"
                  style={{ height: `${h1}%` }}
                  title={`${point.label} ${primaryLabel}: ${point.primary}`}
                />
                <div
                  className="w-3 rounded-t-sm bg-success"
                  style={{ height: `${h2}%` }}
                  title={`${point.label} ${secondaryLabel}: ${point.secondary}`}
                />
              </div>
              <span className="text-[10px] font-medium text-text-secondary whitespace-nowrap">
                {point.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LineTrendChart({
  data,
  primaryLabel = 'Submitted',
  secondaryLabel = 'Resolved',
}: {
  data: TrendPoint[];
  primaryLabel?: string;
  secondaryLabel?: string;
}) {
  if (data.length === 0) {
    return (
      <EmptyState
        compact
        title="No trend data available"
        description="Time-series points appear once matching records exist."
      />
    );
  }

  const width = 560;
  const height = 160;
  const pad = 20;
  const maxVal = Math.max(1, ...data.flatMap((d) => [d.primary, d.secondary]));
  const xStep = data.length > 1 ? (width - pad * 2) / (data.length - 1) : 0;

  const toPoints = (vals: number[]) =>
    vals
      .map((v, idx) => {
        const x = data.length === 1 ? width / 2 : pad + idx * xStep;
        const y = height - pad - (v / maxVal) * (height - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-4 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
          {primaryLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-success" aria-hidden="true" />
          {secondaryLabel}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full overflow-visible" role="img" aria-label="Complaint trend line chart">
        <polyline fill="none" stroke="var(--color-primary)" strokeWidth="2.5" points={toPoints(data.map((d) => d.primary))} />
        <polyline fill="none" stroke="var(--color-success)" strokeWidth="2.5" points={toPoints(data.map((d) => d.secondary))} />
        {data.map((d, idx) => {
          const x = data.length === 1 ? width / 2 : pad + idx * xStep;
          const y1 = height - pad - (d.primary / maxVal) * (height - pad * 2);
          return (
            <g key={d.label}>
              <circle cx={x} cy={y1} r="3.5" fill="var(--color-primary)">
                <title>{`${d.label}: ${primaryLabel} ${d.primary}, ${secondaryLabel} ${d.secondary}`}</title>
              </circle>
              <text x={x} y={height - 2} textAnchor="middle" className="fill-text-secondary text-[9px]">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const DONUT_COLORS = ['#2878B9', '#142B45', '#16A36A', '#E8A33B', '#D94C4C', '#64748B'];

export function DonutChart({
  data,
  ariaLabel = 'Distribution chart',
}: {
  data: BarDatum[];
  ariaLabel?: string;
}) {
  const total = data.reduce((acc, d) => acc + d.value, 0);
  if (total === 0) {
    return <EmptyState compact title="No distribution data" description="Counts appear once matching records exist." />;
  }

  let cumulative = 0;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <svg viewBox="0 0 120 120" className="h-32 w-32 shrink-0" role="img" aria-label={ariaLabel}>
        <g transform="rotate(-90 60 60)">
          {data.map((d, idx) => {
            const pct = d.value / total;
            const dash = pct * circumference;
            const offset = -cumulative * circumference;
            cumulative += pct;
            return (
              <circle
                key={d.key}
                cx="60"
                cy="60"
                r={radius}
                fill="transparent"
                stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                strokeWidth="16"
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={offset}
              >
                <title>{`${d.label}: ${d.value}`}</title>
              </circle>
            );
          })}
        </g>
        <text x="60" y="64" textAnchor="middle" className="fill-text-primary text-sm font-bold">
          {total}
        </text>
      </svg>
      <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
        {data.slice(0, 6).map((d, idx) => (
          <li key={d.key} className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 truncate">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                aria-hidden="true"
              />
              <span className="truncate text-text-primary">{d.label}</span>
            </span>
            <span className="font-mono text-text-secondary tabular-nums">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
