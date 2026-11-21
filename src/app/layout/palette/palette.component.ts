import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  filter,
  forkJoin,
  map,
  of,
  switchMap,
  tap,
} from 'rxjs';

import { SearchApi } from '@core/api/search.api';
import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { ToastService } from '@core/notifications/toast.service';
import { photoUrl } from '@core/placeholders';
import { ThemeService } from '@core/preferences/theme.service';
import { CartStore } from '@core/state/cart.store';
import { Product, RecommendedProduct, VendorSummary } from '@domain/models/catalog.model';
import { EmptyStateComponent } from '@shared/components/empty-state/empty-state.component';
import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';
import { PhotoComponent } from '@shared/components/photo/photo.component';
import { FocusTrapDirective } from '@shared/effects';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { PaletteService } from './palette.service';
import { IconComponent } from '@shared/icons';

export interface PaletteItem {
  id: string;
  kind: 'product' | 'vendor' | 'action';
  title: string;
  subtitle?: string;
  price?: string;
  image?: string | null;
  icon?: string;
  /** Translation key for the right-hand hint. */
  hint: string;
  link?: string;
  variantId?: number;
  run?: () => void;
}

export interface PaletteSection {
  key: string;
  /** Translation key. */
  label: string;
  items: PaletteItem[];
}

interface SearchResults {
  products: Product[];
  vendors: VendorSummary[];
  trending: RecommendedProduct[];
}

/**
 * `<app-palette>` — the ⌘K bar. Products from `search/products`, trending
 * rail when the query is empty, vendors for signed-in customers, plus
 * actions (cart, invoices, returns, loyalty, saved, theme, language).
 * ↑/↓ move, ↵ opens, ⌘↵ / ctrl+↵ adds a product's first variant to the cart.
 * Shortcuts: ⌘K / ctrl+K toggles, `/` opens (outside inputs), Esc closes.
 */
@Component({
  selector: 'app-palette',
  imports: [TranslatePipe, MoneyPipe, EmptyStateComponent, IconComponent, PhotoComponent, FocusTrapDirective, SkeletonComponent],
  providers: [
    ],
  host: { '(document:keydown)': 'onGlobalKey($event)' },
  template: `
    @if (palette.isOpen()) {
      <div class="kbar" (click)="onBackdrop($event)">
        <div
          class="box"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="'palette.title' | translate"
          appFocusTrap
        >
          <div class="in">
            <app-icon name="search" />
            <input
              #q
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls="palette-results"
              [attr.aria-activedescendant]="flat()[index()] ? 'pal-' + flat()[index()]!.id : null"
              [attr.aria-label]="'palette.title' | translate"
              autocomplete="off"
              spellcheck="false"
              [value]="query()"
              [placeholder]="'palette.placeholder' | translate"
              (input)="query.set(q.value)"
              (keydown)="onKey($event)"
            />
            <kbd>esc</kbd>
          </div>
          <div class="res" id="palette-results" role="listbox" [attr.aria-label]="'palette.title' | translate">
            @for (section of sections(); track section.key) {
              <div class="sec" role="presentation" aria-hidden="true">{{ section.label | translate }}</div>
              @for (item of section.items; track item.id) {
                <div
                  class="it"
                  role="option"
                  [id]="'pal-' + item.id"
                  [class.act]="item.kind === 'action'"
                  [class.on]="flat()[index()] === item"
                  [attr.aria-selected]="flat()[index()] === item"
                  (mouseenter)="index.set(flat().indexOf(item))"
                  (click)="go(item, $event.metaKey || $event.ctrlKey)"
                >
                  @if (item.kind === 'action') {
                    <span class="ph icon"><app-icon [name]="item.icon || 'arrow-right'" /></span>
                  } @else {
                    <app-photo
                      class="ph"
                      [src]="item.image"
                      ratio="1/1"
                      [fit]="item.kind === 'vendor' ? 'contain' : 'cover'"
                    />
                  }
                  <div class="txt">
                    <span class="nm" [attr.title]="item.title"><bdi>{{ item.title }}</bdi></span>
                    @if (item.subtitle || item.price) {
                      <small>
                        @if (item.subtitle) { <bdi>{{ item.subtitle }}</bdi> }
                        @if (item.price) {
                          @if (item.subtitle) { <span aria-hidden="true"> · </span> }
                          <span class="pr">{{ item.price | money }}</span>
                        }
                      </small>
                    }
                  </div>
                  <span class="k">{{ item.hint | translate }}</span>
                </div>
              }
            }
            @if (!loading() && flat().length === 0) {
              <app-empty-state
                [title]="'palette.empty' | translate: { query: query() }"
                [body]="'palette.emptyBody' | translate"
              />
            }
            @if (loading() && flat().length === 0) {
              <app-skeleton kind="table-row" [columns]="2" [count]="3" [label]="'palette.loading' | translate" />
            }
          </div>
          <div class="foot">
            <span><kbd>↑</kbd><kbd>↓</kbd> {{ 'palette.navigate' | translate }}</span>
            <span><kbd>↵</kbd> {{ 'palette.open' | translate }}</span>
            <span><kbd>⌘</kbd><kbd>↵</kbd> {{ 'palette.addToCart' | translate }}</span>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .kbar {
      position: fixed;
      inset: 0;
      z-index: 200;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding-block-start: 10vh;
      background: color-mix(in oklab, var(--ink) 30%, transparent);
    }

    .box {
      width: min(720px, 92vw);
      background: var(--elevated);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-3);
      overflow: hidden;
      border: 1px solid var(--border);
    }

    .in {
      display: flex;
      gap: 12px;
      align-items: center;
      padding: 12px 20px;
      border-block-end: 1px solid var(--hairline);
      font-size: var(--cj-text-xl);
      color: var(--muted);

      input {
        flex: 1;
        min-block-size: 44px;
        border: 0;
        background: none;
        outline: 0;
        color: var(--ink);
        font: 400 var(--cj-text-lg) var(--font-body);
        min-width: 0;

        &::placeholder {
          color: var(--muted);
        }

        &::-webkit-search-cancel-button {
          display: none;
        }
      }

      kbd {
        font: 500 var(--cj-text-xs) var(--font-mono);
        border: 1px solid var(--border);
        padding: 2px 8px;
        border-radius: var(--radius-xs);
        color: var(--muted);
      }
    }

    .res {
      max-height: 52vh;
      overflow: auto;
      padding: 8px;
    }

    .sec {
      font-size: var(--cj-text-xs);
      color: var(--muted);
      padding: 12px 12px 4px;
      font-weight: 500;
    }

    /* Media cell (DESIGN §5): fixed slot first (inline-start), then name + muted subtitle. */
    .it {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr) auto;
      gap: 12px;
      align-items: center;
      min-block-size: 56px;
      padding: 8px 12px;
      border-radius: var(--radius-sm);
      cursor: pointer;
      color: var(--text);
      transition: background-color var(--dur-fast) var(--ease);

      &.on {
        background: var(--accent-soft);
      }

      .ph {
        inline-size: 40px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--hairline);
        overflow: hidden;
      }

      .ph.icon {
        block-size: 40px;
        display: grid;
        place-items: center;
        background: var(--sunken);
        color: var(--muted);
        font-size: var(--cj-text-xl);
      }

      .txt {
        min-width: 0;
      }

      .nm {
        display: block;
        color: var(--ink);
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      small {
        display: block;
        font-size: var(--cj-text-sm);
        color: var(--muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .pr {
        font-variant-numeric: tabular-nums;
      }

      .k {
        font-size: var(--cj-text-xs);
        color: var(--muted);
        white-space: nowrap;
      }
    }

    .loading {
      padding: 28px;
      text-align: center;
      color: var(--muted);
      font-size: var(--cj-text-sm);
    }

    app-empty-state {
      display: block;
      padding: 8px;
    }

    .foot {
      display: flex;
      gap: 16px;
      padding: 8px 20px;
      border-block-start: 1px solid var(--hairline);
      font-size: var(--cj-text-xs);
      color: var(--muted);
      flex-wrap: wrap;

      kbd {
        font-family: var(--font-mono);
        border: 1px solid var(--border);
        padding: 1px 4px;
        border-radius: var(--radius-xs);
        margin-inline-end: 4px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaletteComponent {
  readonly palette = inject(PaletteService);
  private readonly search = inject(SearchApi);
  private readonly session = inject(SessionStore);
  private readonly cart = inject(CartStore);
  private readonly toast = inject(ToastService);
  private readonly theme = inject(ThemeService);
  private readonly i18n = inject(I18nService);
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private readonly inputEl = viewChild<ElementRef<HTMLInputElement>>('q');

  readonly query = signal('');
  readonly index = signal(0);
  readonly loading = signal(false);
  private readonly products = signal<Product[]>([]);
  private readonly vendors = signal<VendorSummary[]>([]);
  private readonly trending = signal<RecommendedProduct[]>([]);

  readonly sections = computed<PaletteSection[]>(() => {
    const q = this.query().trim().toLowerCase();
    const out: PaletteSection[] = [];
    const products = this.products();
    if (products.length) {
      out.push({
        key: 'products',
        label: 'palette.products',
        items: products.map((p) => this.productItem(p)),
      });
    }
    const trending = this.trending();
    if (!q && trending.length) {
      out.push({
        key: 'trending',
        label: 'palette.trending',
        items: trending.map((p) => this.trendingItem(p)),
      });
    }
    const vendors = this.vendors();
    if (vendors.length) {
      out.push({
        key: 'vendors',
        label: 'palette.vendors',
        items: vendors.map((v) => this.vendorItem(v)),
      });
    }
    const actions = this.actions().filter((a) => !q || a.title.toLowerCase().includes(q));
    if (actions.length) {
      out.push({ key: 'actions', label: 'palette.actions', items: actions });
    }
    return out;
  });
  readonly flat = computed(() => this.sections().flatMap((section) => section.items));

  constructor() {
    combineLatest([
      toObservable(this.palette.isOpen),
      toObservable(this.query).pipe(debounceTime(180)),
        toObservable(this.i18n.language),
      ])
      .pipe(
        map(([open, q, language]) => ({ open, q: q.trim(), language })),
        distinctUntilChanged((previous, current) => previous.open === current.open
          && previous.q === current.q && previous.language === current.language),
        filter(({ open }) => open),
        tap(() => this.loading.set(true)),
        switchMap(({ q }) => this.fetch(q)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((results) => {
        this.products.set(results.products);
        this.vendors.set(results.vendors);
        this.trending.set(results.trending);
        this.loading.set(false);
        this.index.set(0);
      });

    effect(() => {
      const open = this.palette.isOpen();
      untracked(() => {
        if (open) {
          this.query.set('');
          this.index.set(0);
        }
        this.document.body.style.overflow = open ? 'hidden' : '';
      });
    });

    effect(() => {
      const el = this.inputEl();
      if (el && this.palette.isOpen()) {
        el.nativeElement.focus();
      }
    });

    this.destroyRef.onDestroy(() => {
      this.document.body.style.overflow = '';
    });
  }

  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.palette.close();
    }
  }

  onKey(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.move(-1);
        break;
      case 'Enter': {
        event.preventDefault();
        const item = this.flat()[this.index()];
        if (item) {
          this.go(item, event.metaKey || event.ctrlKey);
        }
        break;
      }
      case 'Escape':
        this.palette.close();
        break;
    }
  }

  onGlobalKey(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.palette.toggle();
      return;
    }
    if (event.key === 'Escape' && this.palette.isOpen()) {
      this.palette.close();
      return;
    }
    if (event.key === '/' && !this.palette.isOpen() && !this.isTyping()) {
      event.preventDefault();
      this.palette.open();
    }
  }

  go(item: PaletteItem, addToCart: boolean): void {
    this.palette.close();
    if (addToCart && item.variantId !== undefined) {
      this.addToCart(item.variantId);
      return;
    }
    if (item.run) {
      item.run();
      return;
    }
    if (item.link) {
      void this.router.navigateByUrl(item.link);
    }
  }

  private move(delta: number): void {
    const count = this.flat().length;
    if (!count) {
      return;
    }
    this.index.set((this.index() + delta + count) % count);
    this.document.querySelector('.kbar .it.on')?.scrollIntoView({ block: 'nearest' });
  }

  private isTyping(): boolean {
    const active = this.document.activeElement;
    return (
      active instanceof HTMLElement &&
      (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) || active.isContentEditable)
    );
  }

  private fetch(q: string) {
    if (!q) {
      return this.search.trending().pipe(
        catchError(() => of([] as RecommendedProduct[])),
        map((trending): SearchResults => ({ products: [], vendors: [], trending })),
      );
    }
    return forkJoin({
      products: this.search.products(q).pipe(
        map((page) => page.items),
        catchError(() => of([] as Product[])),
      ),
      vendors: this.session.isAuthenticated()
        ? this.search.vendors(q).pipe(
            map((page) => page.items),
            catchError(() => of([] as VendorSummary[])),
          )
        : of([] as VendorSummary[]),
    }).pipe(map(({ products, vendors }): SearchResults => ({ products, vendors, trending: [] })));
  }

  private addToCart(variantId: number): void {
    // Guests have a tenant-bound basket, like the product card and product page.
    this.cart
      .add(variantId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toast.show('product.added', { tone: 'success' });
        },
        error: () => undefined,
      });
  }

  private productItem(product: Product): PaletteItem {
    const primary = product.images?.find((img) => img.is_primary) ?? product.images?.[0];
    const variant = product.variants?.[0];
    return {
      id: `product-${product.id}`,
      kind: 'product',
      title: product.name,
      subtitle: product.vendor?.name,
      price: product.price_range?.min ?? variant?.price,
      image: photoUrl(primary?.url ?? product.image_url, 'products', product.id),
      hint: variant ? 'palette.hintAdd' : 'palette.hintOpen',
      link: `/product/${product.slug}`,
      variantId: variant?.id,
    };
  }

  private trendingItem(product: RecommendedProduct): PaletteItem {
    return {
      id: `trending-${product.id}`,
      kind: 'product',
      title: product.name,
      price: product.price,
      image: photoUrl(product.image, 'products', product.id),
      hint: 'palette.hintOpen',
      link: `/product/${product.slug}`,
    };
  }

  private vendorItem(vendor: VendorSummary): PaletteItem {
    return {
      id: `vendor-${vendor.id}`,
      kind: 'vendor',
      title: vendor.name,
      image: photoUrl(vendor.logo_url, 'vendors', vendor.id),
      hint: 'palette.hintVendor',
      link: vendor.slug ? `/vendor/${vendor.slug}` : `/vendor/${vendor.id}`,
    };
  }

  private actions(): PaletteItem[] {
    const t = (key: string): string => String(this.translate.instant(key));
    const isNoir = this.theme.theme() === 'noir';
    return [
      {
        id: 'act-cart',
        kind: 'action',
        title: t('palette.action.cart'),
        icon: 'shopping-bag',
        hint: 'palette.hintAction',
        link: '/cart',
      },
      {
        id: 'act-orders',
        kind: 'action',
        title: t('palette.action.orders'),
        icon: 'receipt',
        hint: 'palette.hintAction',
        link: '/account/orders',
      },
      {
        id: 'act-returns',
        kind: 'action',
        title: t('palette.action.returns'),
        icon: 'rotate-ccw',
        hint: 'palette.hintAction',
        link: '/account/returns',
      },
      {
        id: 'act-loyalty',
        kind: 'action',
        title: t('palette.action.loyalty'),
        icon: 'sparkles',
        hint: 'palette.hintAction',
        link: '/account/loyalty',
      },
      {
        id: 'act-wishlist',
        kind: 'action',
        title: t('palette.action.wishlist'),
        icon: 'heart',
        hint: 'palette.hintAction',
        link: '/account/wishlist',
      },
      {
        id: 'act-theme',
        kind: 'action',
        title: t('palette.action.theme'),
        icon: isNoir ? 'sun' : 'moon',
        hint: 'palette.hintAction',
        run: () => this.theme.toggle(),
      },
      {
        id: 'act-language',
        kind: 'action',
        title: t('nav.switchLanguage'),
        icon: 'globe',
        hint: 'palette.hintAction',
        run: () => this.i18n.toggle(),
      },
    ];
  }
}
