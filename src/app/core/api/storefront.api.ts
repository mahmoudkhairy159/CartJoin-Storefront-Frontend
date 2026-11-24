import { Injectable, inject } from '@angular/core';
import { HttpContext } from '@angular/common/http';
import { Observable, map } from 'rxjs';

import {
  CmsPage,
  CmsPolicyLinks,
  ContentBlock,
  NavigationLocation,
  NavigationMenu,
  PublishedStorefrontDesign,
  StorefrontHome,
  StorefrontSettings,
} from '@domain/models/storefront.model';
import {
  SILENT_BACKGROUND_REQUEST,
  SKIP_CUSTOMER_TOKEN,
  SKIP_LEGACY_SESSION_ID,
} from '@core/interceptors/api-request';
import { ApiClient } from './api-client.service';

export type ListEnvelope<T> = T[] | { data?: T[]; items?: T[] } | undefined;

/** Folds `T[]`, `{ data: T[] }` or `{ items: T[] }` into a plain array. */
export function asArray<T>(value: ListEnvelope<T>): T[] {
  if (Array.isArray(value)) {
    return value;
  }
  return value?.data ?? value?.items ?? [];
}

/**
 * Public storefront surface (`storefront/*`, `cms/*`) — guests may call every
 * endpoint here. `storefront/*` answers 503 while the tenant is in
 * maintenance mode (handled by `errorInterceptor` → `/maintenance`).
 */
@Injectable({ providedIn: 'root' })
export class StorefrontApi {
  private readonly api = inject(ApiClient);

  settings(context?: HttpContext): Observable<StorefrontSettings | undefined> {
    return this.api.get<StorefrontSettings>('storefront/settings', { context });
  }

  publishedDesign(): Observable<PublishedStorefrontDesign | undefined> {
    return this.api.get<PublishedStorefrontDesign>('storefront/design');
  }

  home(context?: HttpContext): Observable<StorefrontHome | undefined> {
    return this.api.get<StorefrontHome>('storefront/home', { context });
  }

  navigationMenus(): Observable<
    (Record<NavigationLocation, NavigationMenu | null> & { policies?: CmsPolicyLinks }) | undefined
  > {
    return this.api.get('cms/navigation-menus', {
      context: new HttpContext().set(SILENT_BACKGROUND_REQUEST, true),
    });
  }

  navigation(location: NavigationLocation): Observable<NavigationMenu | undefined> {
    return this.api.get<NavigationMenu>(`cms/navigation-menus/${location}`, {
      context: new HttpContext().set(SILENT_BACKGROUND_REQUEST, true),
    });
  }

  page(slug: string): Observable<CmsPage | undefined> {
    return this.api.get<CmsPage>(`cms/pages/${encodeURIComponent(slug)}`);
  }

  resolveRedirect(path: string): Observable<{ to: string; status: 301 | 302 } | undefined> {
    return this.api.get('seo/redirects/resolve', {
      params: { path },
      context: new HttpContext()
        .set(SKIP_CUSTOMER_TOKEN, true)
        .set(SKIP_LEGACY_SESSION_ID, true)
        .set(SILENT_BACKGROUND_REQUEST, true),
    });
  }

  previewPage(token: string): Observable<CmsPage | undefined> {
    return this.api.get<CmsPage>(`cms/preview/${encodeURIComponent(token)}`, {
      context: new HttpContext()
        .set(SKIP_CUSTOMER_TOKEN, true)
        .set(SKIP_LEGACY_SESSION_ID, true)
        .set(SILENT_BACKGROUND_REQUEST, true),
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  journalBlocks(): Observable<ContentBlock[]> {
    return this.api.get<ListEnvelope<ContentBlock>>('cms/content-blocks', {
      params: { placement: 'journal' },
    }).pipe(map(asArray));
  }
}
