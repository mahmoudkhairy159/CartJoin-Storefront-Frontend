import { HttpErrorResponse } from '@angular/common/http';
import { FormGroup } from '@angular/forms';

import { ApiValidationError } from '@core/models/api-response.model';

/**
 * Maps a Laravel 422 body onto reactive-form controls as `{ server: message }`
 * errors. Dotted keys (`shipping_address.city`) resolve nested groups; unknown
 * keys are returned so the page can show them at form level.
 */
export function mapLaravelErrorsToForm(error: unknown, form: FormGroup): string[] {
  if (!(error instanceof HttpErrorResponse) || error.status !== 422) {
    return [];
  }
  const body = error.error as Partial<ApiValidationError> | null;
  const unmapped: string[] = [];
  for (const [key, messages] of Object.entries(body?.errors ?? {})) {
    const control = form.get(key) ?? form.get(key.replace(/\.\d+$/, ''));
    const message = messages[0] ?? '';
    if (control) {
      control.setErrors({ ...(control.errors ?? {}), server: message });
      control.markAsTouched();
    } else {
      unmapped.push(message);
    }
  }
  return unmapped;
}
