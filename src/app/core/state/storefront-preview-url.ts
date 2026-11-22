import { environment } from '@env/environment';

const PREVIEW_NONCE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function storefrontPreviewNonce(url: URL): string | null {
  const nonce = url.searchParams.get('designPreview');
  return nonce && PREVIEW_NONCE.test(nonce) ? nonce : null;
}

export function storefrontPreviewLocale(url: URL): 'en' | 'ar' | null {
  const locale = url.searchParams.get('previewLocale');
  return storefrontPreviewNonce(url) && (locale === 'en' || locale === 'ar') ? locale : null;
}

export function storefrontPreviewOrigin(storefront: URL): string | null {
  const value = storefront.searchParams.get('previewOrigin');
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = isLocal(storefront.hostname) && isLocal(url.hostname) &&
      (url.protocol === 'http:' || url.protocol === 'https:');
    return url.origin === value && (environment.designPreviewOrigins.includes(value) || local)
      ? value
      : null;
  } catch {
    return null;
  }
}

export function isStorefrontHomePreview(browser: Window | null): boolean {
  if (!browser?.opener) return false;
  const url = new URL(browser.location.href);
  return url.pathname === '/' && url.searchParams.get('previewArea') === 'home' &&
    !!storefrontPreviewNonce(url) && !!storefrontPreviewOrigin(url);
}

function isLocal(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1';
}
