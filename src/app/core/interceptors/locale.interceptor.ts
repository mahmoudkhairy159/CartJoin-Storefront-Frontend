import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { PreferencesStore } from '@core/preferences/preferences.store';
import { isApiRequest } from './api-request';

/**
 * `Accept-Language` drives translated content (`astrotomic/laravel-translatable`)
 * and `currency_id` drives money formatting server-side. Guests are tracked
 * for "recently viewed" with `X-Session-Id`.
 *
 * Reads the language from `PreferencesStore`, NOT `I18nService`: the translate
 * loader fires while `I18nService` is still being constructed (its constructor
 * calls `translate.use`), so injecting the service here is a circular-DI
 * runtime error (NG0200) that blanks the whole app on boot.
 */
export const localeInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isApiRequest(request)) {
    return next(request);
  }
  const prefs = inject(PreferencesStore);
  const currencyId = prefs.currencyId();
  let cloned = request.clone({
    setHeaders: { 'Accept-Language': prefs.language(), 'X-Session-Id': prefs.sessionId() },
  });
  if (currencyId && !cloned.params.has('currency_id')) {
    cloned = cloned.clone({ params: cloned.params.set('currency_id', String(currencyId)) });
  }
  return next(cloned);
};
