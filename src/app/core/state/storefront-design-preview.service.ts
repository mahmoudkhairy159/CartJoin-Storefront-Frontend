import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';

import { Banner, StorefrontDesign, StorefrontHomePreview } from '@domain/models/storefront.model';
import { StorefrontSettingsStore } from './storefront-settings.store';
import { storefrontPreviewNonce, storefrontPreviewOrigin } from './storefront-preview-url';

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

/** A private preview belongs to this tab and never modifies the published design. */
@Injectable({ providedIn: 'root' })
export class StorefrontDesignPreviewService {
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  private readonly stateSignal = signal<PreviewState | null>(null);
  readonly state = this.stateSignal.asReadonly();
  readonly homeLayout = new URL(this.document.location.href).searchParams.get('previewArea') === 'home';

  constructor() {
    const current = new URL(this.document.location.href);
    if (!current.searchParams.has('designPreview')) {
      return;
    }
    const nonce = storefrontPreviewNonce(current);

    const window = this.document.defaultView;
    const opener: Window | null = window?.opener ?? null;
    const origin = storefrontPreviewOrigin(current);
    if (
      !window ||
      !opener ||
      (this.homeLayout && current.pathname !== '/') ||
      (!PREVIEW_PATHS.has(current.pathname) && !/^\/product\/[\w%-]+$/u.test(current.pathname)) ||
      !origin ||
      !nonce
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
        home?: unknown;
      } | null;
      if (
        message?.type !== 'cartjoin:design-preview:apply' ||
        message.nonce !== nonce ||
        message.tenantKey !== expectedTenantKey
      ) {
        return;
      }
      if (this.homeLayout) {
        if (!isHomePreview(message.home)) return;
        settings.previewHome(message.home);
      } else {
        if (
          !message.design ||
          typeof message.design !== 'object' ||
          Array.isArray(message.design) ||
          (message.banners !== undefined &&
            (!Array.isArray(message.banners) ||
              message.banners.some((banner) => !Number.isSafeInteger(banner?.id))))
        ) return;
        settings.previewDesign(message.design, message.banners);
      }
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

function isHomePreview(value: unknown): value is StorefrontHomePreview {
  if (!value || typeof value !== 'object') return false;
  const home = value as Partial<StorefrontHomePreview>;
  return typeof home.uses_custom_layout === 'boolean' && Array.isArray(home.sections) &&
    home.sections.every((section) => {
      if (section?.type === 'banner_placement') {
        return (section.placement === 'homepage_hero' || section.placement === 'homepage_promo') &&
          (section.banners === undefined || Array.isArray(section.banners));
      }
      return (section?.type === 'featured_category' || section?.type === 'featured_products') &&
        Array.isArray(section.products);
    });
}
