/// <reference lib="es2023.intl" />
import { ARABIC_FORMAT_LOCALE } from '@core/i18n/format-locale';
import { Banner } from '@domain/models/storefront.model';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Inside this window an ending campaign counts down instead of naming a date. */
const COUNTDOWN_WINDOW = 72 * HOUR;

/**
 * What a promotion tile says about its schedule, from the published
 * `starts_at` / `ends_at` only. `null` = no chip (no dates, or already over).
 */
export type PromoTiming =
  | { kind: 'starts' | 'ends'; at: number; relative: null }
  | { kind: 'ends'; at: number; relative: { value: number; unit: 'hour' | 'day' } };

export function promoTiming(
  banner: Pick<Banner, 'starts_at' | 'ends_at'>,
  now: number,
): PromoTiming | null {
  const starts = Date.parse(banner.starts_at ?? '');
  if (Number.isFinite(starts) && starts > now) {
    return { kind: 'starts', at: starts, relative: null };
  }

  const ends = Date.parse(banner.ends_at ?? '');
  if (!Number.isFinite(ends) || ends <= now) {
    return null;
  }
  const left = ends - now;
  if (left > COUNTDOWN_WINDOW) {
    return { kind: 'ends', at: ends, relative: null };
  }
  // Under a day counts hours (rounded up, never "in 0 hours"); otherwise whole days left.
  return {
    kind: 'ends',
    at: ends,
    relative:
      left < DAY
        ? { value: Math.max(1, Math.ceil(left / HOUR)), unit: 'hour' }
        : { value: Math.floor(left / DAY), unit: 'day' },
  };
}

/** The same locales the money pipe uses, so digits match across the page. */
export function promoLocale(language: string): string {
  return language === 'ar' ? ARABIC_FORMAT_LOCALE : 'en-GB';
}

/** "30 Nov" / "in 2 days" — the `{{when}}` part of the chip, localized. */
export function promoWhen(timing: PromoTiming, language: string, now: number): string {
  const locale = promoLocale(language);
  if (timing.relative) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'always' }).format(
      timing.relative.value,
      timing.relative.unit,
    );
  }
  const sameYear = new Date(timing.at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(timing.at);
}
