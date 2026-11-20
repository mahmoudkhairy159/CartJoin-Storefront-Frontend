import { HttpContextToken, HttpRequest } from '@angular/common/http';

import { environment } from '@env/environment';

export const SILENT_BACKGROUND_REQUEST = new HttpContextToken<boolean>(() => false);
export const SKIP_CUSTOMER_TOKEN = new HttpContextToken<boolean>(() => false);
/** Optional measurement uses an admitted tenant capability, never the legacy recommendation session. */
export const SKIP_LEGACY_SESSION_ID = new HttpContextToken<boolean>(() => false);

const FALLBACK_ORIGIN = 'https://storefront.local';

const API_ROOT = toAbsolute(environment.apiBaseUrl.replace(/\/$/, ''));

/**
 * True only for calls to this application's own `user-api` root. Every
 * interceptor is gated on this so that (1) the i18n catalogue fetched from
 * `/i18n/*.json` never enters the chain and (2) the bearer token is never
 * stamped onto a third-party origin (Unsplash placeholders, Paymob redirect).
 */
export function isApiRequest(request: HttpRequest<unknown>): boolean {
  const target = toAbsolute(request.url);
  if (!target || !API_ROOT || target.origin !== API_ROOT.origin) {
    return false;
  }
  return (
    target.pathname === API_ROOT.pathname || target.pathname.startsWith(`${API_ROOT.pathname}/`)
  );
}

function toAbsolute(url: string): URL | null {
  const base = typeof location === 'undefined' ? FALLBACK_ORIGIN : location.origin;
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}
