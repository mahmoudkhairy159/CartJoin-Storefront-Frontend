import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { I18nService } from '@core/i18n/i18n.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { isApiRequest } from './api-request';

/**
 * `Accept-Language` drives translated content (`astrotomic/laravel-translatable`)
 * and `currency_id` drives money formatting server-side. Guests are tracked
 * for "recently viewed" with `X-Session-Id`.
 */
export const localeInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isApiRequest(request)) {
    return next(request);
  }
  const i18n = inject(I18nService);
  const prefs = inject(PreferencesStore);
  const currencyId = prefs.currencyId();
  let cloned = request.clone({
    setHeaders: { 'Accept-Language': i18n.language(), 'X-Session-Id': prefs.sessionId() },
  });
  if (currencyId && !cloned.params.has('currency_id')) {
    cloned = cloned.clone({ params: cloned.params.set('currency_id', String(currencyId)) });
  }
  return next(cloned);
};
