export function formatMoney(
  amountMinor: number,
  currency = 'USD',
  locale = 'en-US'
): string {
  const safeMinor = Number.isFinite(amountMinor) ? Math.round(amountMinor) : 0;
  const zeroDecimalCurrencies = new Set(['JPY', 'KRW', 'VND']);
  const divisor = zeroDecimalCurrencies.has(currency.toUpperCase()) ? 1 : 100;
  const value = safeMinor / divisor;

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: divisor === 1 ? 0 : 2,
      maximumFractionDigits: divisor === 1 ? 0 : 2,
    }).format(value);
  } catch {
    return `${currency.toUpperCase()} ${value.toFixed(divisor === 1 ? 0 : 2)}`;
  }
}

export function parseMajorToMinor(input: string | number, currency = 'USD'): number {
  const zeroDecimalCurrencies = new Set(['JPY', 'KRW', 'VND']);
  const multiplier = zeroDecimalCurrencies.has(currency.toUpperCase()) ? 1 : 100;
  const normalized = typeof input === 'number' ? String(input) : input.replace(/[^0-9.-]/g, '');
  if (!normalized || normalized === '-' || normalized === '.') return 0;

  const [wholePart = '0', fracPart = ''] = normalized.split('.');
  const sign = wholePart.startsWith('-') ? -1 : 1;
  const absWhole = Math.abs(parseInt(wholePart || '0', 10)) || 0;
  if (multiplier === 1) {
    return sign * absWhole;
  }
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const fracNum = parseInt(paddedFrac, 10) || 0;
  return sign * (absWhole * 100 + fracNum);
}

export function minorToMajorInput(amountMinor: number, currency = 'USD'): string {
  const zeroDecimalCurrencies = new Set(['JPY', 'KRW', 'VND']);
  if (zeroDecimalCurrencies.has(currency.toUpperCase())) {
    return String(Math.round(amountMinor));
  }
  return (Math.round(amountMinor) / 100).toFixed(2);
}

export function formatDate(isoDate: string, locale = 'en-US'): string {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00Z` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export function formatDateTime(isoDate: string, locale = 'en-US'): string {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function calculateUtilizationPct(spentMinor: number, allocatedMinor: number): number {
  if (allocatedMinor <= 0) return 0;
  return Math.round((spentMinor * 1000) / allocatedMinor) / 10;
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const sanitized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}
