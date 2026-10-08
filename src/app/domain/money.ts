/**
 * Exact arithmetic on DECIMAL(10,2) strings from the API. Amounts are moved
 * into integer minor units (cents) so no float ever touches a price; the only
 * float-returning helper is `ratio()`, used for progress bars and rings where
 * a percentage — not money — is the output.
 */
export function toCents(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const raw = typeof value === 'number' ? value.toFixed(2) : String(value).trim();
  const negative = raw.startsWith('-');
  const [whole = '0', fraction = ''] = raw.replace(/^[-+]/, '').split('.');
  const cents = Number(whole.replace(/[^\d]/g, '') || '0') * 100 + Number((fraction + '00').slice(0, 2));
  return negative ? -cents : cents;
}

export function fromCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

export function addMoney(...values: (string | number | null | undefined)[]): string {
  return fromCents(values.reduce<number>((sum, value) => sum + toCents(value), 0));
}

export function subMoney(a: string | number | null | undefined, b: string | number | null | undefined): string {
  return fromCents(toCents(a) - toCents(b));
}

export function maxMoney(a: string | number | null | undefined, b: string | number | null | undefined): string {
  return fromCents(Math.max(toCents(a), toCents(b)));
}

export function compareMoney(a: string | number | null | undefined, b: string | number | null | undefined): number {
  return Math.sign(toCents(a) - toCents(b));
}

export function isZeroMoney(value: string | number | null | undefined): boolean {
  return toCents(value) === 0;
}

/** 0–1 progress of `part` towards `whole`; safe for bars and rings only. */
export function ratio(part: string | number | null | undefined, whole: string | number | null | undefined): number {
  const denominator = toCents(whole);
  if (denominator <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, toCents(part) / denominator));
}

/** Percentage 0–100 for `--w` / `--p` custom properties. */
export function percent(part: string | number | null | undefined, whole: string | number | null | undefined): number {
  return Math.round(ratio(part, whole) * 100);
}
