import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { CurrencyCode } from '../types/portfolio';
import { formatSar, formatShares } from '../utils/portfolioMath';

interface MoneyProps {
  value: number;
  currency?: CurrencyCode;
  showDecimals?: boolean;
  className?: string;
  unitClassName?: string;
  showPlus?: boolean;
}

/**
 * Renders numeric currency cleanly inside RTL Arabic prose/tables:
 * the number sits first (right in RTL) isolated in LTR tabular numerals,
 * followed by the Arabic currency unit (left in RTL) without bidi scrambling.
 */
export function Money({
  value,
  currency = 'SAR',
  showDecimals = true,
  className = '',
  unitClassName = 'text-[0.72em] font-sans font-normal text-slate-500',
  showPlus = false,
}: MoneyProps) {
  const sign = showPlus && value > 0 ? '+' : value < 0 ? '-' : '';
  const formatted = formatSar(Math.abs(value), showDecimals);
  const unit = currency === 'USD' ? '$' : 'ر.س';

  return (
    <span className={`inline-flex items-baseline gap-1 whitespace-nowrap ${className}`}>
      <span className="font-mono num-ltr">
        {sign}
        {formatted}
      </span>
      <span className={unitClassName}>{unit}</span>
    </span>
  );
}

export function SharesDisplay({
  shares,
  className = '',
  unitClassName = 'text-xs font-sans font-normal text-slate-500',
}: {
  shares: number;
  className?: string;
  unitClassName?: string;
}) {
  return (
    <span className={`inline-flex items-baseline gap-1 whitespace-nowrap ${className}`}>
      <span className="font-mono num-ltr">{formatShares(shares)}</span>
      <span className={unitClassName}>سهم</span>
    </span>
  );
}

export function SignedPercent({
  percent,
  showIcon = true,
  className = '',
}: {
  percent: number;
  showIcon?: boolean;
  className?: string;
}) {
  const isPositive = percent >= 0;
  const sign = isPositive ? '+' : '-';
  const absFormatted = Math.abs(percent).toFixed(2);

  return (
    <span
      className={`inline-flex items-center gap-0.5 whitespace-nowrap font-mono ${
        isPositive ? 'text-emerald-800' : 'text-rose-700'
      } ${className}`}
    >
      {showIcon &&
        (isPositive ? (
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
        ))}
      <span className="num-ltr">
        {sign}
        {absFormatted}%
      </span>
    </span>
  );
}
