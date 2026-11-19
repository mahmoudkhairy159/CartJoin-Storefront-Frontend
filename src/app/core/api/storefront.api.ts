import { Injectable, inject } from '@angular/core';
import { HttpContext } from '@angular/common/http';
import { Observable, map } from 'rxjs';

import {
  CmsPage,
  ContentBlock,
  NavigationMenu,
  PublishedStorefrontDesign,
  StorefrontHome,
  StorefrontSettings,
} from '@domain/models/storefront.model';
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

  settings(): Observable<StorefrontSettings | undefined> {
    return this.api.get<StorefrontSettings>('storefront/settings');
  }

  publishedDesign(): Observable<PublishedStorefrontDesign | undefined> {
    return this.api.get<PublishedStorefrontDesign>('storefront/design');
  }

  home(context?: HttpContext): Observable<StorefrontHome | undefined> {
    return this.api.get<StorefrontHome>('storefront/home', { context });
  }

  navigation(location: 'header' | 'footer'): Observable<NavigationMenu | undefined> {
    return this.api.get<NavigationMenu>(`cms/navigation-menus/${location}`);
  }

  page(slug: string): Observable<CmsPage | undefined> {
    return this.api.get<CmsPage>(`cms/pages/${encodeURIComponent(slug)}`);
  }

  contentBlocks(): Observable<ContentBlock[]> {
    return this.api.get<ListEnvelope<ContentBlock>>('cms/content-blocks').pipe(map(asArray));
  }
}
