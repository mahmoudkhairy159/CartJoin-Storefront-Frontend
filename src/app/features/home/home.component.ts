import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  linkedSignal,
  untracked,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { Subject, takeUntil, timeout } from 'rxjs';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { I18nService } from '@core/i18n/i18n.service';
import { StorefrontMetadataService } from '@core/seo/storefront-metadata.service';
import { CatalogApi } from '@core/api/catalog.api';
import { StorefrontApi } from '@core/api/storefront.api';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { SessionStore } from '@core/auth/session.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { watchBannerSchedule } from '@core/state/banner-schedule';
import { HttpContext } from '@angular/common/http';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import {
  Brand,
  Category,
  FlashSale,
  FlashSaleItem,
  Product,
  RecommendedProduct,
  VendorSummary,
} from '@domain/models/catalog.model';
import {
  Banner,
  StorefrontHome,
  StorefrontDesign,
  StorefrontSectionKey,
  StorefrontTemplateKey,
  publishedHomeLayoutSignature,
} from '@domain/models/storefront.model';
import {
  EmptyStateComponent,
  ProductCardComponent,
  SkeletonComponent,
  storefrontBannerUrl,
} from '@shared/components';
import { vendorsFromProducts } from '../catalog-common/product-view';
import { IconComponent } from '@shared/icons';
import { PromoShelfComponent } from './promo-shelf/promo-shelf.component';

/** A row of the departments index (live catalogue categories only). */
interface Department {
  id: number;
  name: string;
  count: number | null;
  image: string | null;
  icon: string | null;
}

interface MaisonRow {
  id: number;
  name: string;
  /** Up to two initials for the monogram when there is no usable logo. */
  initials: string;
  slug: string | null;
  logo: string | null;
  tag: string | null;
  rating: number | null;
  count: number | null;
  since: string | null;
}

/** Page size of the new-arrivals rail (`GET storefront/products?sort=newest`). */
const NEWEST_PAGE_SIZE = 8;

function hasCampaignContent(banner: Banner): boolean {
  return !!(
    banner.title?.trim() || banner.subtitle?.trim() || banner.description?.trim() ||
    storefrontBannerUrl(banner.image_url) || storefrontBannerUrl(banner.mobile_image_url) ||
    storefrontBannerUrl(banner.link_url ?? banner.url)
  );
}

/** Up to two initials from a vendor name ("Nile Supplies" → "NS"). */
export function vendorInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}

type EditorialSection = Extract<StorefrontSectionKey, 'chapters' | 'ribbon' | 'quote' | 'story'>;

/** A home editorial block, present only when the tenant wrote its copy. */
interface EditorialBlock {
  key: StorefrontTemplateKey;
  section: EditorialSection;
  heading: string;
  description: string | null;
}

const EDITORIAL: readonly { key: StorefrontTemplateKey; section: EditorialSection }[] = [
  { key: 'home_chapters', section: 'chapters' },
  { key: 'home_ribbon', section: 'ribbon' },
  { key: 'home_story', section: 'story' },
  { key: 'home_quote', section: 'quote' },
];

interface TileFallback {
  id: number;
  slug: string;
  name: string;
  image?: string | null;
  imageVariants?: Product['image_variants'];
  price?: string | null;
  currency?: string;
}

/** A product shape for the shared tile, built from a lighter API row. */
function tileProduct(base: Product | undefined, row: TileFallback): Product {
  const priceRange = row.price ? { min: row.price, max: row.price } : base?.price_range;
  return {
    ...base,
    id: base?.id ?? row.id,
    slug: base?.slug ?? row.slug,
    name: base?.name ?? row.name,
    image_url: base?.image_url ?? row.image ?? null,
    image_variants: base?.image_url ? base.image_variants : row.imageVariants,
    currency: row.currency ?? base?.currency,
    ...(priceRange ? { price_range: priceRange } : {}),
  };
}

/**
 * Home: tenant statement and campaigns, categories, product rails (new,
 * flash, popular) on the shared product tile, vendors, then any editorial
 * blocks the tenant wrote. Nothing renders from invented content.
 */
@Component({
  selector: 'app-home',
  imports: [
    AppImageComponent,
    NgTemplateOutlet,
    RouterLink,
    TranslatePipe,
    ProductCardComponent,
    SkeletonComponent,
    IconComponent,
    PromoShelfComponent,
    EmptyStateComponent,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent {
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly metadata = inject(StorefrontMetadataService);
  private readonly i18n = inject(I18nService);
  private readonly designPreview = inject(StorefrontDesignPreviewService);
  readonly hero = computed(() => this.settings.design()?.hero?.[this.i18n.language()]);

  readonly heroStatementVisible = computed(() => {
    if (!this.sectionVisible('hero') || !this.homeResolved()) return false;
    const copy = this.hero();
    return !this.heroBanners()[0]?.title?.trim() || !!(
      copy?.heading?.trim() || copy?.description?.trim() ||
      copy?.primary_label?.trim() || copy?.secondary_label?.trim()
    );
  });

  sectionVisible(key: StorefrontSectionKey): boolean {
    return this.settings.sectionVisible(key);
  }

  readonly trustVisible = computed(() => this.settings.design()?.sections?.trust === true);

  editorialCopy(key: StorefrontTemplateKey) {
    return this.settings.design()?.templates?.[key]?.[this.i18n.language()];
  }

  private readonly storefront = inject(StorefrontApi);
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly railRef = viewChild<ElementRef<HTMLElement>>('hrail');

  /* ---------- data ---------- */
  readonly home = signal<StorefrontHome | null>(null);
  readonly privateHomePreview = this.settings.homePreview;
  readonly customLayout = computed(() =>
    this.privateHomePreview()?.uses_custom_layout ?? this.home()?.uses_custom_layout === true,
  );
  readonly homeSections = computed(() => this.privateHomePreview()?.sections ?? this.home()?.sections ?? []);
  readonly homeResolved = signal(false);
  private readonly homeFailed = signal(false);
  readonly departmentsLoading = signal(true);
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
      (this.settings.previewBanners('homepage_hero', this.i18n.language()) ??
        this.inSchedule(this.publishedHero())).filter(hasCampaignContent),
  );
  readonly promoBanners = computed(
    () =>
      (this.settings.previewBanners('homepage_promo', this.i18n.language()) ??
        this.inSchedule(this.publishedPromo())).filter(hasCampaignContent),
  );
  /**
   * Every visible home campaign, hero first. Each banner keeps its placement
   * so measurement stays associated with the original slot.
   */
  readonly campaigns = computed<Banner[]>(() => [
    ...(this.sectionVisible('hero') ? this.heroBanners() : []),
    ...(this.sectionVisible('promotions') ? this.promoBanners() : []),
  ]);
  readonly leadCampaigns = computed(() => this.campaigns().slice(0, 1));
  readonly remainingCampaigns = computed(() => this.campaigns().slice(1));
  /** The first eligible campaign belongs to the hero placement. */
  readonly campaignLeadIsHero = computed(
    () => this.sectionVisible('hero') && this.heroBanners().length > 0,
  );
  readonly newest = signal<Product[]>([]);
  readonly newestLoading = signal(true);
  private readonly newestFailed = signal(false);
  private readonly trendingLoading = signal(false);
  private readonly flashLoading = signal(false);
  private readonly trendingFailed = signal(false);
  private readonly flashFailed = signal(false);
  /** Next page of the new-arrivals rail is being fetched (skeleton tiles at the end). */
  readonly newestLoadingMore = signal(false);
  private readonly newestPage = signal(1);
  private readonly newestLastPage = signal(1);
  readonly newestHasMore = computed(() => this.newestPage() < this.newestLastPage());
  /** Scroll position of the rail, for the arrow states. */
  readonly railAtStart = signal(true);
  readonly railAtEnd = signal(false);
  /** The next arrow is off only at the true end: scrolled to the end with no page left. */
  readonly railNextDisabled = computed(
    () => this.railAtEnd() && !this.newestHasMore() && !this.newestLoadingMore(),
  );
  readonly flash = signal<FlashSale | null>(null);
  readonly trending = signal<RecommendedProduct[]>([]);
  readonly apiVendors = signal<MaisonRow[] | null>(null);
  readonly apiCategories = signal<Category[] | null>(null);
  readonly brokenDepartmentImages = linkedSignal({
    source: this.apiCategories,
    computation: () => new Set<string>(),
  });

  readonly isAuthenticated = this.session.isAuthenticated;

  readonly featured = computed<Product[]>(() =>
    this.customLayout()
      ? this.homeSections().flatMap((section) => section.type === 'banner_placement' ? [] : section.products)
      : this.home()?.featured_products ?? [],
  );

  /** Vendors for the vendors list (API, else derived from loaded products). */
  readonly maisons = computed<MaisonRow[]>(() => {
    const fromApi = this.apiVendors();
    if (fromApi && fromApi.length) {
      return fromApi;
    }
    return vendorsFromProducts([...this.featured(), ...this.newest()])
      .slice(0, 6)
      .map((vendor) => this.rowFromSummary(vendor));
  });

  /** Layout by count: one featured card, a few equal columns, or a grid. */
  readonly vendorLayout = computed<'single' | 'few' | 'many'>(() => {
    const count = this.maisons().length;
    return count <= 1 ? 'single' : count <= 3 ? 'few' : 'many';
  });

  /** Logos that failed to load swap to the vendor monogram. */
  readonly brokenLogos = signal<ReadonlySet<number>>(new Set());

  /**
   * Brand wall from the same public, tenant-scoped catalogue as the Brands directory.
   */
  readonly wallBrands = signal<Brand[]>([]);
  readonly brokenBrandLogos = signal<ReadonlySet<number>>(new Set());
  /** The brand whose logo fills the stage: the last one pointed at, else the first. */
  readonly stagedBrand = signal<number | null>(null);
  readonly stagedBrandId = computed(() => {
    const brands = this.wallBrands();
    const staged = this.stagedBrand();
    return brands.some((brand) => brand.id === staged) ? staged : (brands[0]?.id ?? null);
  });

  readonly departments = computed<Department[]>(() => {
    // Live catalogue categories only — an empty catalogue hides the section.
    const categories = this.apiCategories();
    if (!categories || !categories.length) {
      return [];
    }
    return categories.filter((category) => !!category.name?.trim()).slice(0, 8).map((c) => ({
      id: c.id,
      name: c.name,
      count: c.products_count ?? null,
      image: c.image_url?.trim() || null,
      icon: c.icon_url?.trim() || null,
    }));
  });

  /** Live flash offers as shared product tiles (sale price shown). */
  readonly flashProducts = computed<Product[]>(() => {
    const sale = this.flash();
    if (!sale) {
      return [];
    }
    return sale.products
      .filter((item) => item.availability !== 'unavailable' && !!this.flashSlug(item))
      .slice(0, 4)
      .map((item) =>
        tileProduct(item.product, {
          id: item.product_id ?? item.product?.id ?? item.variant_id,
          slug: this.flashSlug(item) ?? '',
          name: item.product_name ?? item.product?.name ?? '',
          image: item.image_url,
          price: item.sale_price,
          currency: item.currency ?? sale.currency,
        }),
      );
  });

  readonly catalogMessage = computed(() => {
    if (this.newestLoading() || this.newest().length) return null;
    if (this.newestFailed()) return 'error';
    const showsTrending = this.sectionVisible('featured');
    const showsFlash = this.sectionVisible('promotions');
    if (
      !this.homeResolved() || this.home()?.sponsored_products?.length ||
      (this.customLayout() && showsTrending && this.featured().length > 0) ||
      (showsTrending && (this.trendingLoading() || this.trendingProducts().length)) ||
      (showsFlash && (this.flashLoading() || this.flashProducts().length))
    ) return null;
    if (this.homeFailed() || (showsTrending && this.trendingFailed()) || (showsFlash && this.flashFailed())) {
      return 'incomplete';
    }
    return 'empty';
  });

  /** Trending rows as shared product tiles, reusing a loaded product when we have one. */
  readonly trendingProducts = computed<Product[]>(() => {
    const loaded = [...this.featured(), ...this.newest()];
    return this.trending().map((item) =>
      tileProduct(
        loaded.find((product) => product.id === item.id),
        { id: item.id, slug: item.slug, name: item.name, image: item.image, imageVariants: item.image_variants, price: item.price },
      ),
    );
  });

  /** Tenant-written editorial copy, in a fixed order; nothing renders without it. */
  readonly editorialBlocks = computed<EditorialBlock[]>(() =>
    EDITORIAL.filter(({ section }) => this.sectionVisible(section)).flatMap(({ key, section }) => {
      const copy = this.editorialCopy(key);
      const heading = copy?.heading?.trim();
      return heading
        ? [{ key, section, heading, description: copy?.description?.trim() || null }]
        : [];
    }),
  );

  readonly flashCountdown = signal({ h: '00', m: '00', s: '00' });

  constructor() {
    let lastContext: string | undefined;
    let lastLayout: string | undefined;
    effect(() => {
      const context = `${this.preferences.language()}:${this.preferences.currencyId()}:${this.isAuthenticated()}`;
      const layout = this.designPreview.state() === null ? this.settings.publishedHomeLayout() : undefined;
      const contextChanged = context !== lastContext;
      if (!contextChanged && layout !== undefined && lastLayout === undefined) {
        const loaded = this.home();
        if (loaded) {
          lastLayout = publishedHomeLayoutSignature(loaded.settings?.design);
        } else if (this.homeResolved()) {
          lastLayout = layout;
        }
      }
      const layoutChanged = layout !== undefined && lastLayout !== undefined && layout !== lastLayout;
      lastContext = context;
      if (layout !== undefined && (contextChanged || lastLayout !== undefined)) lastLayout = layout;
      if (!contextChanged && !layoutChanged) return;
      untracked(() => {
        this.reload.next();
        this.loadHome(!contextChanged);
      });
    });

    effect(() => {
      this.preferences.language();
      this.preferences.currencyId();
      this.isAuthenticated();
      if (!this.settings.settingsLoaded()) return;
      const sections = this.settings.design()?.sections;
      untracked(() => {
        this.reloadSections.next();
        this.loadSections(sections);
      });
    });

    effect(() => {
      this.preferences.language();
      this.preferences.currencyId();
      this.isAuthenticated();
      this.settings.flashSalesAvailable();
      this.settings.design()?.sections?.promotions;
      untracked(() => this.loadFlash());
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
    if (!rail) return;
    if (direction === 1 && this.railAtEnd() && this.newestHasMore()) {
      this.loadMoreNewest();
    }
    const rtl = document.documentElement.dir === 'rtl';
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    rail.scrollBy({
      left: direction * (rtl ? -1 : 1) * rail.clientWidth * 0.8,
      behavior: reduce ? 'auto' : 'smooth',
    });
  }

  /** Track the rail position; fetch the next page when the end is near. */
  onRailScroll(): void {
    const rail = this.railRef()?.nativeElement;
    if (!rail) return;
    // RTL scrollLeft runs 0 → negative, so measure distances on its magnitude.
    const offset = Math.abs(rail.scrollLeft);
    const remaining = rail.scrollWidth - rail.clientWidth - offset;
    this.railAtStart.set(offset < 4);
    this.railAtEnd.set(remaining < 4);
    if (remaining < rail.clientWidth) {
      this.loadMoreNewest();
    }
  }

  loadMoreNewest(): void {
    if (this.newestLoading() || this.newestLoadingMore() || !this.newestHasMore()) return;
    const page = this.newestPage() + 1;
    this.newestLoadingMore.set(true);
    this.catalog
      .products({ sort: 'newest', per_page: NEWEST_PAGE_SIZE, page })
      .pipe(takeUntil(this.reloadSections), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          const seen = new Set(this.newest().map((product) => product.id));
          this.newest.update((items) => [
            ...items,
            ...result.items.filter((product) => !seen.has(product.id)),
          ]);
          this.newestPage.set(result.pagination.current_page || page);
          this.newestLastPage.set(result.pagination.last_page || page);
          this.newestLoadingMore.set(false);
          this.syncRailSoon();
        },
        error: () => {
          // Stop paging on failure; the error interceptor already toasted.
          this.newestLastPage.set(this.newestPage());
          this.newestLoadingMore.set(false);
        },
      });
  }

  /** Re-measure the rail after new tiles render. */
  private syncRailSoon(): void {
    setTimeout(() => {
      const rail = this.railRef()?.nativeElement;
      if (!rail) return;
      const remaining = rail.scrollWidth - rail.clientWidth - Math.abs(rail.scrollLeft);
      this.railAtStart.set(Math.abs(rail.scrollLeft) < 4);
      this.railAtEnd.set(remaining < 4);
    });
  }

  /** Brands without a usable logo show their initials, like vendors. */
  protected readonly initials = vendorInitials;

  markBrokenBrandLogo(id: number): void {
    this.brokenBrandLogos.update((ids) => new Set(ids).add(id));
  }

  markBrokenDepartmentImage(url: string): void {
    this.brokenDepartmentImages.update((urls) => new Set(urls).add(url));
  }

  markBrokenLogo(id: number): void {
    this.brokenLogos.update((ids) => new Set(ids).add(id));
  }

  retryNewest(): void {
    if (this.newestFailed() && !this.newestLoading()) this.loadNewest();
  }

  /* ---------- helpers ---------- */
  private readonly preferences = inject(PreferencesStore);
  private readonly reload = new Subject<void>();
  private readonly reloadSections = new Subject<void>();
  private readonly refreshFlash = new Subject<void>();
  private flashClockOffset = 0;

  private flashSlug(item: FlashSaleItem): string | undefined {
    return item.product_slug ?? item.product?.slug;
  }

  private refreshBanners(): void {
    if (!this.sectionVisible('hero') && !this.sectionVisible('promotions')) return;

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

  private loadHome(background: boolean): void {
    this.storefront
      .home(background ? new HttpContext().set(SILENT_BACKGROUND_REQUEST, true) : undefined)
      .pipe(timeout({ first: 12_000 }), takeUntil(this.reload), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (home) => {
          if (!home && background) return;
          this.home.set(home ?? null);
          if (home) this.metadata.apply({ kind: 'home', seo: home.seo, design: home.settings?.design });
          this.homeFailed.set(!home);
          this.homeResolved.set(true);
        },
        error: () => {
          if (background) return;
          this.homeFailed.set(true);
          this.homeResolved.set(true);
        },
      });
  }

  private loadSections(sections: StorefrontDesign['sections']): void {
    const visible = (section: StorefrontSectionKey) => sections?.[section] !== false;
    this.trendingLoading.set(visible('featured'));

    if (visible('newest') || visible('featured') || visible('makers')) {
      this.loadNewest();
    } else {
      this.newestLoading.set(false);
    }

    if (visible('featured')) {
      this.catalog
        .trending()
        .pipe(takeUntil(this.reloadSections), takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (items) => {
            this.trending.set(items.slice(0, 4));
            this.trendingFailed.set(false);
            this.trendingLoading.set(false);
          },
          error: () => {
            this.trending.set([]);
            this.trendingFailed.set(true);
            this.trendingLoading.set(false);
          },
        });
    }

    if (visible('makers')) {
      this.catalog
        .vendors(undefined, { per_page: 6 })
        .pipe(takeUntil(this.reloadSections), takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (page) =>
            this.apiVendors.set(
              page.items.filter((vendor) => !!vendor.name?.trim()).slice(0, 6).map((vendor) => ({
                id: vendor.id,
                name: vendor.name,
                initials: vendorInitials(vendor.name),
                slug: vendor.slug ?? null,
                logo: vendor.logo_url || null,
                tag: vendor.description?.trim() || null,
                rating: vendor.rating ? Number(vendor.rating) : null,
                count: vendor.products_count ?? null,
                since: vendor.approved_since
                  ? new Date(vendor.approved_since).getFullYear().toString()
                  : null,
              })),
            ),
          error: () => this.apiVendors.set(null),
        });
    }

    this.loadBrands();

    if (visible('departments')) {
      this.departmentsLoading.set(true);
      this.catalog
        .categoriesTree(undefined, 1, 8)
        .pipe(takeUntil(this.reloadSections), takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (page) => {
            this.apiCategories.set(page.items);
            this.departmentsLoading.set(false);
          },
          error: () => this.departmentsLoading.set(false),
        });
    } else {
      this.departmentsLoading.set(false);
    }
  }

  private loadNewest(): void {
    this.newestLoading.set(true);
    this.newestFailed.set(false);
    this.newestLoadingMore.set(false);
    this.newestPage.set(1);
    this.newestLastPage.set(1);
    this.catalog
      .products({ sort: 'newest', per_page: NEWEST_PAGE_SIZE, page: 1 })
      .pipe(takeUntil(this.reloadSections), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.newest.set(page.items);
          this.newestPage.set(page.pagination.current_page || 1);
          this.newestLastPage.set(page.pagination.last_page || 1);
          this.newestLoading.set(false);
          this.syncRailSoon();
        },
        error: () => {
          this.newestFailed.set(true);
          this.newestLoading.set(false);
        },
      });
  }

  private loadBrands(): void {
    if (!this.sectionVisible('brand_wall')) {
      this.wallBrands.set([]);
      return;
    }
    this.catalog
      .brands({ per_page: 12 })
      .pipe(takeUntil(this.reloadSections), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => this.wallBrands.set(page.items.filter((brand) => !!brand.name?.trim())),
        error: () => this.wallBrands.set([]),
      });
  }

  private rowFromSummary(vendor: VendorSummary): MaisonRow {
    return {
      id: vendor.id,
      name: vendor.name,
      initials: vendorInitials(vendor.name),
      slug: vendor.slug ?? null,
      logo: vendor.logo_url || null,
      tag: null,
      rating: null,
      count: null,
      since: null,
    };
  }

  private loadFlash(): void {
    this.refreshFlash.next();
    if (!this.sectionVisible('promotions') || this.settings.flashSalesAvailable() !== true) {
      this.flash.set(null);
      this.flashFailed.set(false);
      this.flashLoading.set(false);
      return;
    }
    this.flashLoading.set(!this.flash());
    this.catalog
      .flashSale()
      .pipe(
        takeUntil(this.refreshFlash),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (sale) => {
          const serverTime = Date.parse(sale?.server_time ?? '');
          this.flashClockOffset = Number.isFinite(serverTime) ? serverTime - Date.now() : 0;
          this.flash.set(sale && sale.products?.length ? sale : null);
          this.flashFailed.set(false);
          this.flashLoading.set(false);
          this.tickCountdown();
        },
        error: () => {
          this.flash.set(null);
          this.flashFailed.set(true);
          this.flashLoading.set(false);
        },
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
