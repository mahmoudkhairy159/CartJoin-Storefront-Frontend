import { DOCUMENT } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { SessionStore } from '@core/auth/session.store';
import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { isApiRequest, SKIP_CUSTOMER_TOKEN } from './api-request';

const UNAUTHENTICATED_PATHS = [
  '/auth/login',
  '/auth/social-login',
  '/auth/forgot-password',
  '/auth/resend-code',
  '/auth/reset-password',
] as const;

export function isUnauthenticatedAuthPath(url: string): boolean {
  return UNAUTHENTICATED_PATHS.some((path) => url.includes(path));
}

/** Adds the customer JWT (`user-api` guard) to authenticated API calls. */
export const authTokenInterceptor: HttpInterceptorFn = (request, next) => {
  const token = inject(SessionStore).credential()?.token;
  if (!token || request.context.get(SKIP_CUSTOMER_TOKEN) || !isApiRequest(request) ||
      isCmsEditorPreview(inject(DOCUMENT).location.pathname) ||
      isUnauthenticatedAuthPath(request.url)) {
    return next(request);
  }
  return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
