import { HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError, switchMap } from 'rxjs';

import { SessionStore } from '@core/auth/session.store';
import { AuthService } from '@core/auth/auth.service';
import { isShopperFeatureDenial } from '@core/state/feature-access.store';
const RENEWED = new HttpContextToken<boolean>(() => false);
import { ToastService } from '@core/notifications/toast.service';
import { SILENT_BACKGROUND_REQUEST, isApiRequest } from './api-request';
import { isUnauthenticatedAuthPath } from './auth-token.interceptor';

/**
 * Error policy (mirrors the dashboards):
 * - 401 on an authenticated call: drop the session, send to sign-in, keep the return url.
 * - 404 is a page-level state (cross-tenant resources are 404 by design) — never a toast.
 * - 422 flows to the form (`mapLaravelErrorsToForm`), never a toast.
 * - 503 on `storefront/*`: tenant in maintenance mode → dedicated page.
 * - Everything else: one toast with the backend `message` when present.
 */
export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  const session = inject(SessionStore);
  const injector = inject(Injector);
  const router = inject(Router);
  const toast = inject(ToastService);
  const sessionGeneration = session.generation();

  return next(request).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || !isApiRequest(request)) {
        return throwError(() => error);
      }
      if (request.context.get(SILENT_BACKGROUND_REQUEST) || isShopperFeatureDenial(error)) {
        return throwError(() => error);
      }
      switch (error.status) {
        case 401:
          if (sessionGeneration !== session.generation()) {
            return throwError(() => error);
          }
          if (
            !isUnauthenticatedAuthPath(request.url) &&
            !request.url.includes('/auth/token/refresh') &&
            !request.context.get(RENEWED) &&
            session.credential()
          ) {
            return injector
              .get(AuthService)
              .refresh()
              .pipe(
                catchError((refreshError: unknown) => {
                  if (sessionGeneration !== session.generation()) {
                    return throwError(() => refreshError);
                  }
                  session.clear();
                  void router.navigate(['/auth/sign-in'], {
                    queryParams: { returnUrl: router.url },
                  });
                  return throwError(() => refreshError);
                }),
                switchMap(() => {
                  const credential = session.credential();
                  if (!credential || sessionGeneration !== session.generation()) {
                    return throwError(() => error);
                  }
                  return next(request.clone({
                    context: request.context.set(RENEWED, true),
                    setHeaders: { Authorization: `Bearer ${credential.token}` },
                  }));
                }),
              );
          }
          if (
            !isUnauthenticatedAuthPath(request.url) &&
            !request.url.includes('/auth/token/refresh')
          ) {
            session.clear();
            void router.navigate(['/auth/sign-in'], { queryParams: { returnUrl: router.url } });
          }
          break;
        case 404:
        case 422:
          break;
        case 503: {
          const message = (error.error as { message?: unknown } | null)?.message;
          if (request.url.includes('/storefront/')) {
            void router.navigate(['/maintenance'], {
              state: { maintenanceMessage: typeof message === 'string' ? message : null },
            });
          } else {
            toast.show('errors.generic', { translate: true, tone: 'danger' });
          }
          break;
        }
        default: {
          const message = (error.error as { message?: string } | null)?.message;
          toast.show(message || 'errors.generic', { translate: !message, tone: 'danger' });
        }
      }
      return throwError(() => error);
    }),
  );
};
