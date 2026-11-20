import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

import { compareMoney } from '@domain/money';

/** Matches the backend `decimal:0,2` rule (ApplyGiftCardRequest). */
const DECIMAL_PATTERN = /^\d+(\.\d{1,2})?$/;

/**
 * Client mirror of `ApplyGiftCardRequest`: a required decimal string that is
 * `> 0` and `<= max` (the remaining payable amount). Comparisons use the exact
 * cents helpers — never `parseFloat`.
 */
export function giftCardAmountValidators(max: () => string): ValidatorFn {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const value = (control.value ?? '').trim();
    if (!value) {
      return { required: true };
    }
    if (!DECIMAL_PATTERN.test(value)) {
      return { decimal: true };
    }
    if (compareMoney(value, '0') <= 0) {
      return { positive: true };
    }
    if (compareMoney(value, max()) > 0) {
      return { exceedsRemaining: true };
    }
    return null;
  };
}

/** Normalises typed input ("12", "12.5") to a 2-decimal string for the API. */
export function toDecimalString(value: string): string {
  const raw = value.trim();
  if (!DECIMAL_PATTERN.test(raw)) {
    return raw;
  }
  const [whole = '0', fraction = ''] = raw.split('.');
  return `${whole}.${(fraction ?? '').padEnd(2, '0')}`;
}
