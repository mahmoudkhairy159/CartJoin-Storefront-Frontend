import { DOCUMENT } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { PreferencesStore } from '@core/preferences/preferences.store';
import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { storefrontPreviewNonce } from '@core/state/storefront-preview-url';
import { isApiRequest, SKIP_LEGACY_SESSION_ID } from './api-request';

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
  const document = inject(DOCUMENT);
  const editor = isCmsEditorPreview(document.location.pathname);
  const skipLegacy = editor || !!storefrontPreviewNonce(new URL(document.location.href)) ||
    request.context.get(SKIP_LEGACY_SESSION_ID);
  const headers = (skipLegacy ? request.headers.delete('X-Session-Id') : request.headers).set(
    'Accept-Language',
    editor && document.documentElement.lang === 'ar' ? 'ar' : editor ? 'en' : prefs.language(),
  );
  let cloned = request.clone({
    headers: skipLegacy ? headers : headers.set('X-Session-Id', prefs.sessionId()),
  });
  if (currencyId && !cloned.params.has('currency_id')) {
    cloned = cloned.clone({ params: cloned.params.set('currency_id', String(currencyId)) });
  }
  return next(cloned);
};
