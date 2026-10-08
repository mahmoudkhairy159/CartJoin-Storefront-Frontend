import { AbstractControl, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';

/** What `<app-field-error>` renders: a translation key or a verbatim backend message. */
export interface FieldMessage {
  text: string;
  translate: boolean;
  params?: Record<string, unknown>;
}

/**
 * First error of a control as a message. Backend (`server`) messages win and
 * are shown verbatim — they already arrive localised via `Accept-Language`.
 */
export function describeControlError(control: AbstractControl | null | undefined): FieldMessage | null {
  if (!control || !control.errors || !(control.touched || control.dirty)) {
    return null;
  }
  const errors = control.errors;
  if (typeof errors['server'] === 'string') {
    return { text: errors['server'], translate: false };
  }
  if (errors['required']) {
    return { text: 'errors.required', translate: true };
  }
  if (errors['minlength']) {
    const requirement = errors['minlength'] as { requiredLength: number };
    return { text: 'errors.minLength', translate: true, params: { count: requirement.requiredLength } };
  }
  if (errors['maxlength']) {
    const requirement = errors['maxlength'] as { requiredLength: number };
    return { text: 'errors.maxLength', translate: true, params: { count: requirement.requiredLength } };
  }
  if (errors['mismatch']) {
    return { text: 'errors.passwordsMismatch', translate: true };
  }
  if (errors['min'] || errors['max'] || errors['pattern'] || errors['email']) {
    return { text: 'errors.invalid', translate: true };
  }
  return { text: 'errors.invalid', translate: true };
}

/** Group-level validator: `password` and `password_confirmation` must agree. */
export const passwordsMatch: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const password = group.get('password');
  const confirmation = group.get('password_confirmation');
  if (!password || !confirmation) {
    return null;
  }
  const mismatch = password.value !== confirmation.value;
  const others = { ...(confirmation.errors ?? {}) };
  delete others['mismatch'];
  confirmation.setErrors(mismatch ? { ...others, mismatch: true } : Object.keys(others).length ? others : null);
  return mismatch ? { mismatch: true } : null;
};

/** Marks every control touched so `<app-field-error>` speaks up on a failed submit. */
export function touchAll(group: FormGroup): void {
  group.markAllAsTouched();
  Object.values(group.controls).forEach((control) => control.updateValueAndValidity({ onlySelf: true }));
}

/** Password strength 0–4: length ≥ 8, an uppercase letter, a digit, a symbol. */
export function passwordStrength(value: string | null | undefined): number {
  const v = value ?? '';
  return [v.length >= 8, /[A-Z]/.test(v), /\d/.test(v), /[^\w]/.test(v)].filter(Boolean).length;
}

/** `+20 10 •••• 2231` — keeps the last four digits of a phone number. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) {
    return '';
  }
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) {
    return phone;
  }
  return `${phone.slice(0, Math.max(0, phone.length - digits.length + 2)).trim()} •••• ${digits.slice(-4)}`;
}
