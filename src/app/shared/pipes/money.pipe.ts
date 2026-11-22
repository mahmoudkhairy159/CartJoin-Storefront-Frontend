/// <reference lib="es2023.intl" />
import { Pipe, PipeTransform, inject } from '@angular/core';

import { ARABIC_FORMAT_LOCALE } from '@core/i18n/format-locale';
import { I18nService } from '@core/i18n/i18n.service';

/**
 * Formats a DECIMAL string from the API without ever parsing it into a float
 * for arithmetic: the string is split on the decimal point and grouped.
 * `{{ '2450.00' | money:'EGP' }}` → "2,450 EGP" (trailing .00 dropped,
 * other fractions kept: "319.50 EGP"). Without a currency the amount is
 * formatted without a code — callers never guess a currency.
 */
@Pipe({ name: 'money', pure: false })
export class MoneyPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  private readonly formats = new Map<string, Intl.NumberFormat>();

  transform(
    value: string | number | null | undefined,
    currency?: string | null,
    showCurrency = true,
  ): string {
    if (value === null || value === undefined || value === '') {
      return '';
    }
    const raw = typeof value === 'number' ? value.toFixed(2) : String(value);
    if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
      return '';
    }
    const arabic = this.i18n.language() === 'ar';
    const locale = arabic ? ARABIC_FORMAT_LOCALE : 'en';
    const fraction = raw.split('.')[1]?.replace(/0+$/, '') ?? '';
    const hasCode = !!currency && /^[A-Z]{3}$/.test(currency);
    const key = [locale, currency ?? '', showCurrency, fraction.length].join('|');
    let formatter = this.formats.get(key);
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, {
        minimumFractionDigits: fraction.length,
        maximumFractionDigits: fraction.length,
        ...(arabic && showCurrency && hasCode
          ? ({ style: 'currency', currency, currencyDisplay: 'symbol' } as const)
          : {}),
      });
      this.formats.set(key, formatter);
    }
    const formatted = formatter
      .formatToParts(raw as `${number}`)
      .map((part) => part.value)
      .join('');
    return showCurrency && hasCode && !(arabic && hasCode) ? `${formatted} ${currency}` : formatted;
  }
}
