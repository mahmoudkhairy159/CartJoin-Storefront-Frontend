import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';

import { Banner, StorefrontDesign } from '@domain/models/storefront.model';
import { environment } from '@env/environment';
import { StorefrontSettingsStore } from './storefront-settings.store';

type PreviewState = 'pending' | 'applied' | 'unavailable';

const PREVIEW_PATHS = new Set([
  '/',
  '/shop',
  '/vendor',
  '/brands',
  '/flash',
  '/branches',
  '/faqs',
  '/journal',
  '/cart',
  '/checkout',
  '/auth/sign-in',
  '/auth/forgot',
  '/track',
  '/maintenance',
  '/design-preview-not-found',
]);

function isLocal(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1';
}

function dashboardOrigin(value: string | null, storefront: URL): string | null {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    const local =
      isLocal(storefront.hostname) &&
      isLocal(url.hostname) &&
      (url.protocol === 'http:' || url.protocol === 'https:');
    return url.origin === value && (environment.designPreviewOrigins.includes(value) || local)
      ? value
      : null;
  } catch {
    return null;
  }
}

/** A private preview belongs to this tab and never modifies the published design. */
@Injectable({ providedIn: 'root' })
export class StorefrontDesignPreviewService {
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  private readonly stateSignal = signal<PreviewState | null>(null);
  readonly state = this.stateSignal.asReadonly();

  constructor() {
    const current = new URL(this.document.location.href);
    const nonce = current.searchParams.get('designPreview');
    if (nonce === null) {
      return;
    }

    const window = this.document.defaultView;
    const opener: Window | null = window?.opener ?? null;
    const origin = dashboardOrigin(current.searchParams.get('previewOrigin'), current);
    if (
      !window ||
      !opener ||
      (!PREVIEW_PATHS.has(current.pathname) && !/^\/product\/[\w%-]+$/u.test(current.pathname)) ||
      !origin ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(nonce)
    ) {
      this.stateSignal.set('unavailable');
      return;
    }

    const settings = inject(StorefrontSettingsStore);
    this.stateSignal.set('pending');
    let expectedTenantKey: string | undefined;
    const receive = (event: MessageEvent<unknown>) => {
      if (
        event.source !== opener ||
        event.origin !== origin ||
        !expectedTenantKey ||
        window.location.pathname !== current.pathname
      ) {
        return;
      }
      const message = event.data as {
        type?: string;
        nonce?: string;
        tenantKey?: string;
        design?: StorefrontDesign;
        banners?: Banner[];
      } | null;
      if (
        message?.type !== 'cartjoin:design-preview:apply' ||
        message.nonce !== nonce ||
        message.tenantKey !== expectedTenantKey ||
        !message.design ||
        typeof message.design !== 'object' ||
        Array.isArray(message.design) ||
        (message.banners !== undefined &&
          (!Array.isArray(message.banners) ||
            message.banners.some((banner) => !Number.isSafeInteger(banner?.id))))
      ) {
        return;
      }
      settings.previewDesign(message.design, message.banners);
      this.stateSignal.set('applied');
      opener.postMessage(
        { type: 'cartjoin:design-preview:applied', nonce, tenantKey: expectedTenantKey },
        origin,
      );
      cleanup();
    };

    const timeout = window.setTimeout(() => {
      this.stateSignal.set('unavailable');
      cleanup();
    }, 10000);
    const cleanup = () => {
      window.removeEventListener('message', receive);
      window.clearTimeout(timeout);
    };
    this.destroy.onDestroy(cleanup);
    window.addEventListener('message', receive);

    effect(() => {
      if (this.stateSignal() !== 'pending' || !settings.settingsLoaded() || expectedTenantKey) {
        return;
      }
      expectedTenantKey = settings.previewTenantKey();
      if (!expectedTenantKey || window.location.pathname !== current.pathname) {
        this.stateSignal.set('unavailable');
        cleanup();
        return;
      }
      opener.postMessage(
        { type: 'cartjoin:design-preview:ready', nonce, tenantKey: expectedTenantKey },
        origin,
      );
    });
  }
}
