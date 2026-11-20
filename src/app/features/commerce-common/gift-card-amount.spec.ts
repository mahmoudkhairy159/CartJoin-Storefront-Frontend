import { FormControl } from '@angular/forms';

import { giftCardAmountValidators, toDecimalString } from './gift-card-amount';

describe('Gift card amount validation', () => {
  const validate = (value: string, remaining = '100.00') => {
    const control = new FormControl(value, {
      nonNullable: true,
      validators: [giftCardAmountValidators(() => remaining)],
    });
    return control.errors;
  };

  it('requires an amount', () => {
    expect(validate('')).toEqual({ required: true });
    expect(validate('   ')).toEqual({ required: true });
  });

  it('rejects non-decimal input, mirroring the backend decimal:0,2 rule', () => {
    expect(validate('abc')).toEqual({ decimal: true });
    expect(validate('12,5')).toEqual({ decimal: true });
    expect(validate('1.234')).toEqual({ decimal: true });
    expect(validate('-5')).toEqual({ decimal: true });
  });

  it('rejects zero and negative amounts', () => {
    expect(validate('0')).toEqual({ positive: true });
    expect(validate('0.00')).toEqual({ positive: true });
  });

  it('accepts amounts up to the remaining payable', () => {
    expect(validate('100.00')).toBeNull();
    expect(validate('99.99')).toBeNull();
    expect(validate('0.01')).toBeNull();
    expect(validate('70', '1500.50')).toBeNull();
  });

  it('rejects amounts above the remaining payable', () => {
    expect(validate('100.01')).toEqual({ exceedsRemaining: true });
    expect(validate('1500.51', '1500.50')).toEqual({ exceedsRemaining: true });
  });

  it('revalidates against the new remaining when the ceiling changes', () => {
    let remaining = '80.00';
    const control = new FormControl('', {
      nonNullable: true,
      validators: [giftCardAmountValidators(() => remaining)],
    });
    control.setValue('80.00');
    expect(control.valid).toBe(true);
    remaining = '40.00';
    // Validators are re-run by the caller when the remaining changes (the cart
    // component does this from an effect on `giftCardRemaining`).
    control.updateValueAndValidity();
    expect(control.valid).toBe(false);
    expect(control.errors).toEqual({ exceedsRemaining: true });
  });

  it('normalises typed input to a 2-decimal string for the API', () => {
    expect(toDecimalString('12')).toBe('12.00');
    expect(toDecimalString('12.5')).toBe('12.50');
    expect(toDecimalString('12.55')).toBe('12.55');
    expect(toDecimalString(' 12 ')).toBe('12.00');
  });
});
