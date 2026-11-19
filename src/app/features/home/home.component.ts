import { FlashOfferComponent } from '../flash/flash-offer.component';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  untracked,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CreditCard,
  LucideAngularModule,
  ReceiptText,
  RotateCcw,
  Package,
} from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';

import { Subject, takeUntil } from 'rxjs';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { I18nService } from '@core/i18n/i18n.service';
import { CatalogApi } from '@core/api/catalog.api';
import { StorefrontApi } from '@core/api/storefront.api';
import { SessionStore } from '@core/auth/session.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { watchBannerSchedule } from '@core/state/banner-schedule';
import { HttpContext } from '@angular/common/http';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import { MeasuredBannerDirective } from '@core/measurement/measured-banner.directive';
import { PLACEHOLDER, gradientFor, photoUrl } from '@core/placeholders';
import {
  Category,
  FlashSale,
  Product,
  RecommendedProduct,
  VendorSummary,
} from '@domain/models/catalog.model';
import {
  StorefrontHome,
  StorefrontSectionKey,
  StorefrontTemplateKey,
} from '@domain/models/storefront.model';
import {
  ProductCardComponent,
  SectionHeadComponent,
  SkeletonComponent,
  StorefrontBannerComponent,
} from '@shared/components';
import { ScrollService } from '@shared/effects';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import {
  initialOf,
  pad2,
  productGradient,
  productImage,
  productPrice,
  recommendedImage,
  translatedTitle,
  vendorsFromProducts,
} from '../catalog-common/product-view';

/** One real product in the static hero deck. */
interface DeckCard {
  product: Product;
  i: number;
}

/** A row of the departments index (API category or static guest fallback). */
interface Department {
  id: number | null;
  nameKey: string | null;
  name: string | null;
  count: number | null;
  searchTerm: string;
  image: string;
  gradient: string;
}

interface MaisonRow {
  id: number;
  name: string;
  slug: string | null;
  logo: string;
  gradient: string;
  tag: string | null;
  rating: number | null;
  count: number | null;
  since: string | null;
}

const STATIC_DEPARTMENTS: readonly { key: string; search: string }[] = [
  { key: 'leather', search: 'leather' },
  { key: 'ceramics', search: 'ceramics' },
  { key: 'skincare', search: 'skincare' },
  { key: 'books', search: 'books' },
  { key: 'textiles', search: 'textiles' },
  { key: 'jewellery', search: 'jewellery' },
  { key: 'pantry', search: 'pantry' },
];

@Component({
  selector: 'app-home',
  imports: [
    RouterLink,
    TranslatePipe,
    MoneyPipe,
    ProductCardComponent,
    FlashOfferComponent,
    SectionHeadComponent,
    SkeletonComponent,
    StorefrontBannerComponent,
    MeasuredBannerDirective,
    LucideAngularModule,
  ],
  providers: [
    provideLucideIcons({
      ArrowRight,
      ArrowLeft,
      ArrowDown,
      ArrowUpRight,
      ReceiptText,
      RotateCcw,
      CreditCard,
      Package,
    }),
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent {
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly i18n = inject(I18nService);
  readonly hero = computed(() => this.settings.design()?.hero?.[this.i18n.language()]);

  sectionVisible(key: StorefrontSectionKey): boolean {
    return this.settings.sectionVisible(key);
  }

  editorialCopy(key: StorefrontTemplateKey) {
    return this.settings.design()?.templates?.[key]?.[this.i18n.language()];
  }

  private readonly storefront = inject(StorefrontApi);
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly scroll = inject(ScrollService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly railRef = viewChild<ElementRef<HTMLElement>>('hrail');
  private readonly chapterRefs = viewChildren<ElementRef<HTMLElement>>('chapter');

  /* ---------- data ---------- */
  readonly home = signal<StorefrontHome | null>(null);
  private readonly publishedHero = computed(
    () => this.home()?.banners?.homepage_hero ?? this.home()?.homepage_hero ?? [],
  );
  private readonly publishedPromo = computed(
    () => this.home()?.banners?.homepage_promo ?? this.home()?.homepage_promo ?? [],
  );
  private readonly inSchedule = watchBannerSchedule(
    () => this.home()?.banner_schedule,
    () => [...this.publishedHero(), ...this.publishedPromo()],
    () => this.refreshBanners(),
  );
  readonly heroBanners = computed(
    () =>
      this.settings.previewBanners('homepage_hero', this.i18n.language()) ??
      this.inSchedule(this.publishedHero()),
  );
  readonly promoBanners = computed(
    () =>
      this.settings.previewBanners('homepage_promo', this.i18n.language()) ??
      this.inSchedule(this.publishedPromo()),
  );
  readonly newest = signal<Product[]>([]);
  readonly newestTotal = signal(0);
  readonly newestLoading = signal(true);
  readonly flash = signal<FlashSale | null>(null);
  readonly trending = signal<RecommendedProduct[]>([]);
  readonly apiVendors = signal<MaisonRow[] | null>(null);
  readonly apiCategories = signal<Category[] | null>(null);

  readonly isAuthenticated = this.session.isAuthenticated;

  readonly featured = computed<Product[]>(() => this.home()?.featured_products ?? []);

  /** Fanned hero deck: featured products, else the newest three. */
  readonly deck = computed<DeckCard[]>(() => {
    const source = this.featured().length >= 3 ? this.featured() : this.newest();
    return source.slice(0, 3).map((product, i) => {
      return { product, i };
    });
  });

  /** Vendors for the marquee and the maisons list (API when signed in, derived otherwise). */
  readonly maisons = computed<MaisonRow[]>(() => {
    const fromApi = this.apiVendors();
    if (fromApi && fromApi.length) {
      return fromApi;
    }
    return vendorsFromProducts([...this.featured(), ...this.newest()]).map((vendor, i) =>
      this.rowFromSummary(vendor, i),
    );
  });

  readonly marquee = computed(() => {
    const names = this.maisons().map((m) => m.name);
    return names;
  });

  readonly departments = computed<Department[]>(() => {
    // Live catalog categories only (root categories with children) — no
    // static department stand-ins. Empty catalog → empty section.
    const categories = this.apiCategories();
    if (!categories || !categories.length) {
      return [];
    }
    return categories.slice(0, 7).map((c, i) => ({
      id: c.id,
      nameKey: null,
      name: c.name,
      count: c.products_count ?? null,
      searchTerm: c.name,
      image: photoUrl(c.image_url, 'categories', c.id ?? i),
      gradient: gradientFor(c.id ?? i),
    }));
  });

  readonly flashItems = computed(() => {
    const sale = this.flash();
    if (!sale) {
      return [];
    }
    return sale.products.filter((item) => item.availability !== 'unavailable').slice(0, 3);
  });

  readonly flashCountdown = signal({ h: '00', m: '00', s: '00' });

  /* ---------- section heads ---------- */
  readonly deptTitle = translatedTitle([
    { key: 'home.deptTitle1' },
    { key: 'home.deptTitle2', em: true },
    { key: 'home.deptTitle3' },
  ]);
  readonly freshTitle = translatedTitle([
    { key: 'home.freshTitle1' },
    { key: 'home.freshTitle2', em: true },
    { key: 'home.freshTitle3' },
  ]);
  readonly maisonsTitle = translatedTitle([
    { key: 'home.maisonsTitle1', em: true },
    { key: 'home.maisonsTitle2' },
    { key: 'home.maisonsTitle3', em: true },
    { key: 'home.maisonsTitle4' },
  ]);
  readonly trendingTitle = translatedTitle([
    { key: 'home.trendingTitle1' },
    { key: 'home.trendingTitle2', em: true },
    { key: 'home.trendingTitle3' },
  ]);

  /* ---------- rail ---------- */
  readonly railProgress = signal(20);
  readonly railDragging = signal(false);
  private dragStartX = 0;
  private dragStartScroll = 0;

  /* ---------- chapters ---------- */
  readonly activeChapter = signal(0);
  readonly chapterRolling = signal(false);
  readonly chapterImages = [PLACEHOLDER.story, PLACEHOLDER.story2, PLACEHOLDER.story3];
  readonly chapters = [0, 1, 2];
  readonly ribbonSteps = [0, 1, 2];
  readonly wall = [0];
  readonly trustRows = [
    { icon: 'receipt-text', key: 'invoice' },
    { icon: 'rotate-ccw', key: 'returns' },
    { icon: 'credit-card', key: 'pay' },
    { icon: 'package', key: 'points' },
  ];
  readonly storyImage = PLACEHOLDER.story;

  readonly pad2 = pad2;
  readonly productPrice = productPrice;
  readonly productImage = productImage;
  readonly productGradient = productGradient;
  readonly recommendedImage = recommendedImage;
  readonly initialOf = initialOf;

  constructor() {
    effect(() => {
      this.preferences.language();
      this.preferences.currencyId();
      this.isAuthenticated();
      untracked(() => {
        this.reload.next();
        this.load();
      });
    });

    // Which chapter sits nearest the viewport centre drives the pinned image + numeral.
    effect(() => {
      this.scroll.y();
      const chapters = this.chapterRefs();
      if (!chapters.length) {
        return;
      }
      const centre = window.innerHeight / 2;
      let best = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      chapters.forEach((ref, i) => {
        const rect = ref.nativeElement.getBoundingClientRect();
        const distance = Math.abs(rect.top + rect.height / 2 - centre);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = i;
        }
      });
      if (best !== this.activeChapter()) {
        this.activeChapter.set(best);
        this.chapterRolling.set(false);
        requestAnimationFrame(() => this.chapterRolling.set(true));
      }
    });

    let ticks = 0;
    const timer = setInterval(() => {
      this.tickCountdown();
      if (globalThis.document?.visibilityState === 'visible' && ++ticks % 30 === 0) {
        this.loadFlash();
      }
    }, 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  /* ---------- events ---------- */
  scrollRail(direction: 1 | -1): void {
    const rail = this.railRef()?.nativeElement;
    const rtl = document.documentElement.dir === 'rtl';
    rail?.scrollBy({ left: direction * (rtl ? -1 : 1) * rail.clientWidth * 0.6, behavior: 'auto' });
  }

  onRailScroll(): void {
    const rail = this.railRef()?.nativeElement;
    if (!rail) {
      return;
    }
    const max = rail.scrollWidth - rail.clientWidth;
    const ratio = max > 0 ? rail.scrollLeft / max : 0;
    this.railProgress.set(Math.abs(ratio) * 80 + 20);
  }

  onRailPointerDown(event: PointerEvent): void {
    const rail = this.railRef()?.nativeElement;
    if (!rail || event.pointerType !== 'mouse') {
      return;
    }
    this.railDragging.set(true);
    this.dragStartX = event.clientX;
    this.dragStartScroll = rail.scrollLeft;
  }

  onRailPointerMove(event: PointerEvent): void {
    const rail = this.railRef()?.nativeElement;
    if (!rail || !this.railDragging()) {
      return;
    }
    rail.scrollLeft = this.dragStartScroll - (event.clientX - this.dragStartX);
  }

  onRailPointerUp(): void {
    this.railDragging.set(false);
  }

  /** Attribution only when this recommendation has a matching loaded product. */
  makerFor(id: number): string | null {
    return (
      [...this.featured(), ...this.newest()].find((product) => product.id === id)?.vendor?.name ??
      null
    );
  }

  /* ---------- helpers ---------- */
  private readonly preferences = inject(PreferencesStore);
  private readonly reload = new Subject<void>();
  private readonly refreshFlash = new Subject<void>();
  private flashClockOffset = 0;

  private refreshBanners(): void {
    this.storefront
      .home(new HttpContext().set(SILENT_BACKGROUND_REQUEST, true))
      .pipe(takeUntil(this.reload), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fresh) => {
          if (!fresh) return;
          this.home.update((home) => home && {
            ...home,
            banners: fresh.banners,
            banner_schedule: fresh.banner_schedule,
          });
        },
        error: () => undefined,
      });
  }

  private load(): void {
    this.storefront
      .home()
      .pipe(takeUntil(this.reload), takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (home) => this.home.set(home ?? null), error: () => this.home.set(null) });

    this.catalog
      .products({ sort: 'newest', per_page: 8 })
      .pipe(takeUntil(this.reload), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.newest.set(page.items);
          this.newestTotal.set(page.pagination.total);
          this.newestLoading.set(false);
        },
        error: () => this.newestLoading.set(false),
      });

    this.loadFlash();

    this.catalog
      .trending()
      .pipe(takeUntil(this.reload), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => this.trending.set(items.slice(0, 4)),
        error: () => this.trending.set([]),
      });

    // Browsing surfaces are public on the backend now — load for guests too.
    this.catalog
      .vendors()
      .pipe(takeUntil(this.reload), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) =>
          this.apiVendors.set(
            page.items.slice(0, 6).map((vendor, i) => ({
              id: vendor.id,
              name: vendor.name,
              slug: vendor.slug ?? null,
              logo: photoUrl(vendor.logo_url, 'vendors', vendor.id ?? i),
              gradient: gradientFor(vendor.id ?? i),
              tag: vendor.description ?? null,
              rating: vendor.rating ?? null,
              count: vendor.products_count ?? null,
              since: vendor.approved_since
                ? new Date(vendor.approved_since).getFullYear().toString()
                : null,
            })),
          ),
        error: () => this.apiVendors.set(null),
      });

    this.catalog
      .categoriesTree()
      .pipe(takeUntil(this.reload), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (tree) => this.apiCategories.set(tree),
        error: () => this.apiCategories.set(null),
      });
  }

  private rowFromSummary(vendor: VendorSummary, index: number): MaisonRow {
    return {
      id: vendor.id,
      name: vendor.name,
      slug: vendor.slug ?? null,
      logo: photoUrl(vendor.logo_url, 'vendors', vendor.id ?? index),
      gradient: gradientFor(vendor.id ?? index),
      tag: null,
      rating: null,
      count: null,
      since: null,
    };
  }

  private loadFlash(): void {
    this.refreshFlash.next();
    this.catalog
      .flashSale()
      .pipe(
        takeUntil(this.refreshFlash),
        takeUntil(this.reload),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (sale) => {
          const serverTime = Date.parse(sale?.server_time ?? '');
          this.flashClockOffset = Number.isFinite(serverTime) ? serverTime - Date.now() : 0;
          this.flash.set(sale && sale.products?.length ? sale : null);
          this.tickCountdown();
        },
        error: () => this.flash.set(null),
      });
  }

  private tickCountdown(): void {
    const sale = this.flash();
    if (!sale) {
      return;
    }
    const ms = Date.parse(sale.ends_at) - Date.now() - this.flashClockOffset;
    if (ms <= 0) {
      this.flash.set(null);
      return;
    }
    const remaining = Math.ceil(ms / 1000);
    const h = String(Math.floor(remaining / 3600)).padStart(2, '0');
    const m = String(Math.floor((remaining % 3600) / 60)).padStart(2, '0');
    const s = String(remaining % 60).padStart(2, '0');
    const current = this.flashCountdown();
    if (current.h !== h || current.m !== m || current.s !== s) {
      this.flashCountdown.set({ h, m, s });
    }
  }
}
