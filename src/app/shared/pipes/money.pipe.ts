import { Pipe, PipeTransform, inject } from '@angular/core';

import { I18nService } from '@core/i18n/i18n.service';

/**
 * Formats a DECIMAL string from the API without ever parsing it into a float
 * for arithmetic: the string is split on the decimal point and grouped.
 * `{{ '2450.00' | money:'EGP' }}` → "2,450 EGP" (trailing .00 dropped,
 * other fractions kept: "319.50 EGP").
 */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  transform(value: string | number | null | undefined, currency = 'EGP', showCurrency = true): string {
    if (value === null || value === undefined || value === '') {
      return '';
    }
    const raw = typeof value === 'number' ? value.toFixed(2) : String(value);
    const negative = raw.startsWith('-');
    const [whole = '0', fraction = ''] = raw.replace('-', '').split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const trimmedFraction = fraction.replace(/0+$/, '');
    const number = trimmedFraction ? `${grouped}.${trimmedFraction}` : grouped;
    const signed = negative ? `−${number}` : number;
    if (!showCurrency) {
      return signed;
    }
    return this.i18n.language() === 'ar' ? `${signed} ${currency}` : `${signed} ${currency}`;
  }
}
