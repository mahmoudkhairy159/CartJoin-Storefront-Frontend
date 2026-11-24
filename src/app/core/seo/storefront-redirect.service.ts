import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { CanActivateFn } from '@angular/router';
import { Observable, catchError, map, of } from 'rxjs';
import { StorefrontApi } from '@core/api/storefront.api';
import { storefrontPreviewNonce } from '@core/state/storefront-preview-url';
import { privateStorefrontPath, redirectLocation, storefrontRouteKey } from './storefront-seo.mjs';

type Result = 'redirected' | 'missing' | 'gone' | 'error';

@Injectable({ providedIn: 'root' })
export class StorefrontRedirectService {
  private readonly document = inject(DOCUMENT);
  private readonly api = inject(StorefrontApi);

  follow(path = this.document.location.href): Observable<Result> {
    const source = new URL(path, this.document.location.origin);
    if (source.origin !== this.document.location.origin || privateStorefrontPath(source.pathname) ||
        storefrontPreviewNonce(source) ||
        this.document.documentElement.dataset['storefrontRedirectChecked'] === storefrontRouteKey(source)) {
      return of('missing');
    }
    return this.api.resolveRedirect(source.pathname + source.search).pipe(
      map((rule) => {
        const destination = rule && [301, 302].includes(rule.status) && redirectLocation(rule.to, source);
        if (!destination) return 'missing';
        this.document.location.replace(destination);
        return 'redirected';
      }),
      catchError((error: { status?: number }) => of<Result>(
        error.status === 410 ? 'gone' : [404, 422].includes(error.status ?? 0) ? 'missing' : 'error',
      )),
    );
  }
}

/** The wildcard and legacy CMS route can also be reached through SPA navigation. */
export const followStorefrontRedirect: CanActivateFn = (_route, state) =>
  inject(StorefrontRedirectService).follow(state.url).pipe(map((result) => result !== 'redirected'));
