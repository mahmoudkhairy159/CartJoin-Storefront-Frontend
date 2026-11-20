import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, PRIMARY_OUTLET, Router } from '@angular/router';
import { filter, map } from 'rxjs';

import { I18nService } from '@core/i18n/i18n.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { AnnouncementPage } from '@domain/models/storefront.model';

const PAGE_TARGETS: Partial<Record<string, AnnouncementPage>> = {
  '': 'home',
  shop: 'shop',
  product: 'product',
  flash: 'flash',
  page: 'content',
  cart: 'cart',
  checkout: 'checkout',
};
const MAX_TIMER_DELAY = 2_147_483_647;

/**
 * The tenant's announcement for the current page and time.
 *
 * Tenants author one bilingual string — Arabic and English separated by " | ".
 * The active language picks its segment; a string without the separator
 * (single-language announcement) is shown as-is for both languages.
 */
@Component({
  selector: 'app-ticker',
  template: `
    @if (announcement(); as bar) {
      <div class="ticker">
        @if (bar.url) {
          <a [href]="bar.url">{{ localizedText() }}</a>
        } @else {
          {{ localizedText() }}
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .ticker {
      background: var(--sunken);
      color: var(--text);
      padding: 8px var(--gutter);
      font-size: var(--cj-text-xs);
      line-height: 1.6;
      text-align: center;
      border-block-end: 1px solid var(--hairline);
    }
    a {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      &:hover {
        text-decoration: underline;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TickerComponent {
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly currentTime = signal(Date.now());
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  private readonly expiry = computed(() => {
    const expiresAt = this.settings.announcement()?.expires_at;
    return expiresAt ? Date.parse(expiresAt) : null;
  });

  readonly announcement = computed(() => {
    const bar = this.settings.announcement();
    const expiry = this.expiry();
    const now = Math.max(this.currentTime(), Date.now());
    if (!bar || (expiry !== null && (!Number.isFinite(expiry) || expiry <= now))) {
      return null;
    }
    if (!bar.pages?.length) {
      return bar;
    }
    const path = this.router.parseUrl(this.url()).root.children[PRIMARY_OUTLET]?.segments[0]?.path;
    const target = PAGE_TARGETS[path ?? ''];
    return target && bar.pages.includes(target) ? bar : null;
  });

  readonly localizedText = computed(() => {
    const bar = this.announcement();
    if (!bar?.text) {
      return '';
    }
    // Arabic is authored first, English second — match the tenant's authoring
    // order rather than assuming a fixed position for either segment.
    const segments = bar.text.split('|').map((part) => part.trim());
    if (segments.length < 2) {
      return bar.text;
    }
    return this.i18n.language() === 'ar' ? (segments[0] ?? '') : (segments[1] ?? segments[0]);
  });

  constructor() {
    effect((onCleanup) => {
      const expiry = this.expiry();
      if (expiry === null) {
        return;
      }
      const remaining = expiry - Math.max(this.currentTime(), Date.now());
      if (remaining > 0) {
        const timer = setTimeout(
          () => this.currentTime.set(Date.now()),
          Math.min(remaining, MAX_TIMER_DELAY),
        );
        onCleanup(() => clearTimeout(timer));
      }
    });
  }
}
