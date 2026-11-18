import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { SessionStore } from '@core/auth/session.store';
import { isApiRequest } from './api-request';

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
  if (!token || !isApiRequest(request) || isUnauthenticatedAuthPath(request.url)) {
    return next(request);
  }
  return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
