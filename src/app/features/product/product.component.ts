import { MeasuredProductViewDirective } from '@core/measurement/measured-product-view.directive';
import { MeasuredBannerDirective } from '@core/measurement/measured-banner.directive';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { watchBannerSchedule } from '@core/state/banner-schedule';
import { HttpContext } from '@angular/common/http';
import { INLINE_READ_ERRORS } from '@core/interceptors/error.interceptor';
import {
  DOCUMENT,
  DatePipe,
  DecimalPipe,
  NgTemplateOutlet,
  isPlatformBrowser,
} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  TemplateRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import type { ImageSource } from '@cartjoin/dashboard-core/image';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { StorefrontMetadataService } from '@core/seo/storefront-metadata.service';
import { StorefrontRedirectService } from '@core/seo/storefront-redirect.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { finalize } from 'rxjs/operators';

import { CatalogApi } from '@core/api/catalog.api';
import { ApiClient } from '@core/api/api-client.service';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { BuyerPriceService } from '@core/state/buyer-price.service';
import { CartStore } from '@core/state/cart.store';
import {
  FeatureAccessStore,
  QUESTION_ASK,
  REVIEW_CREATE,
  REVIEW_VOTE,
  STOCK_WATCH_SUBSCRIBE,
} from '@core/state/feature-access.store';
import { WishlistStore } from '@core/state/wishlist.store';
import {
  AttributeValue,
  Product,
  ProductVariant,
  RatingSummary,
} from '@domain/models/catalog.model';
import { ProductQuestion, Review, ReviewImage } from '@domain/models/engagement.model';
import { Banner, BannerSchedule, StorefrontProduct } from '@domain/models/storefront.model';
import {
  DrawerService,
  EmptyStateComponent,
  GuestSheetService,
  LightboxService,
  PhotoComponent,
  ProductCardComponent,
  SkeletonComponent,
  StatusBadgeComponent,
  StorefrontBannerComponent,
} from '@shared/components';
import { StickyCtaDirective } from '@shared/effects';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { NotFoundComponent } from '../not-found/not-found.component';
import {
  defaultVariant,
  initialOf,
  isVariantAvailable,
  productImage,
  ratingOf,
  reviewCountOf,
  savePercent,
} from '../catalog-common/product-view';
import { IconComponent } from '@shared/icons';

interface GalleryImage {
  url: string;
  alt: string;
  sources?: ImageSource[];
}

interface ColourOption {
  value: string;
  label: string;
  hex: string;
  available: boolean;
}

interface SizeOption {
  value: string;
  label: string;
  available: boolean;
}

type ReviewFilter = 'all' | 'photos' | 'verified' | 'five' | 'critical';

const REVIEW_FILTERS: readonly { key: ReviewFilter; labelKey: string }[] = [
  { key: 'all', labelKey: 'product.reviewsAll' },
  { key: 'photos', labelKey: 'product.reviewsWithPhotos' },
  { key: 'verified', labelKey: 'product.verified' },
  { key: 'five', labelKey: 'product.reviewsFive' },
  { key: 'critical', labelKey: 'product.reviewsCritical' },
];

@Component({
  selector: 'app-product',
  imports: [
    MeasuredProductViewDirective,
    MeasuredBannerDirective,
    DatePipe,
    DecimalPipe,
    EmptyStateComponent,
    NgTemplateOutlet,
    RouterLink,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    ProductCardComponent,
    SkeletonComponent,
    StatusBadgeComponent,
    NotFoundComponent,
    StorefrontBannerComponent,
    StickyCtaDirective,
    IconComponent,
  ],
  providers: [],
  templateUrl: './product.component.html',
  styleUrl: './product.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductComponent {
  private readonly preferences = inject(PreferencesStore);
  private readonly storefrontSettings = inject(StorefrontSettingsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly metadata = inject(StorefrontMetadataService);
  private readonly redirects = inject(StorefrontRedirectService);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly offerQuery = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly manuallySelected = signal(false);
  private readonly activeOfferTime = signal(Date.now());
  private readonly offerClockOffset = signal(0);
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly cart = inject(CartStore);
  readonly purchasesPaused = this.cart.purchasesPaused;
  private readonly wishlist = inject(WishlistStore);
  private readonly featureAccess = inject(FeatureAccessStore);
  private readonly guestSheet = inject(GuestSheetService);
  private readonly drawer = inject(DrawerService);
  private readonly translate = inject(TranslateService);
  private readonly lightbox = inject(LightboxService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly sizeGuideTpl = viewChild<TemplateRef<unknown>>('sizeGuide');

  readonly adding = signal(false);
  readonly added = signal(false);
  private addedTimer: ReturnType<typeof setTimeout> | undefined;

  readonly isAuthenticated = this.session.isAuthenticated;
  readonly questionRestriction = computed(() => this.featureAccess.messageKey(QUESTION_ASK));
  readonly reviewRestriction = computed(() => this.featureAccess.messageKey(REVIEW_CREATE));
  readonly voteRestriction = computed(() => this.featureAccess.messageKey(REVIEW_VOTE));
  readonly reviewFilters = REVIEW_FILTERS;
  readonly distributionRows = [5, 4, 3, 2, 1];

  /* ---------- route + product ---------- */
  private readonly slug = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  readonly product = signal<Product | null>(null);
  private readonly publishedSideBanners = signal<Banner[]>([]);
  private readonly bannerSchedule = signal<BannerSchedule | undefined>(undefined);
  private readonly inSchedule = watchBannerSchedule(
    this.bannerSchedule,
    this.publishedSideBanners,
    () => this.refreshMerchandising('banners'),
  );
  readonly sideBanners = computed(
    () =>
      this.storefrontSettings.previewBanners('product_page_side', this.preferences.language()) ??
      this.inSchedule(this.publishedSideBanners()),
  );
  readonly loading = signal(true);
  readonly notFound = signal(false);
  readonly canRetry = computed(() => !this.loading() && !this.notFound() && !this.product());

  /* ---------- gallery ---------- */
  readonly gallery = computed<GalleryImage[]>(() => {
    const product = this.product();
    if (!product) {
      return [];
    }
    const images = new Map<string, GalleryImage>();
    for (const image of product.images ?? []) {
      if (image.url && !images.has(image.url)) {
        images.set(image.url, {
          url: image.url,
          alt: image.alt_text ?? product.name,
          sources: image.image_variants,
        });
      }
    }
    for (const variant of product.variants ?? []) {
      const url = variant.image_url;
      if (url && !images.has(url)) {
        images.set(url, { url, alt: product.name, sources: variant.image_variants });
      }
    }
    if (images.size === 0) {
      const fallback = productImage(product);
      if (fallback) {
        images.set(fallback, { url: fallback, alt: product.name, sources: product.image_variants });
      }
    }
    return [...images.values()].slice(0, 6);
  });
  readonly activeImage = signal(0);
  readonly mainImage = computed(
    () => this.gallery()[this.activeImage()] ?? this.gallery()[0] ?? null,
  );

  /* ---------- variants ---------- */
  readonly variants = computed<ProductVariant[]>(() => this.product()?.variants ?? []);
  readonly selectedColour = signal<string | null>(null);
  readonly selectedSize = signal<string | null>(null);

  readonly colours = computed<ColourOption[]>(() => {
    const seen = new Map<string, ColourOption>();
    for (const variant of this.variants()) {
      for (const attr of variant.attribute_values ?? []) {
        if (attr.color_hex && !seen.has(attr.value)) {
          seen.set(attr.value, {
            value: attr.value,
            label: attr.label,
            hex: attr.color_hex,
            available: false,
          });
        }
      }
    }
    for (const option of seen.values()) {
      option.available = this.variants().some(
        (v) => hasAttribute(v, option.value, true) && isVariantAvailable(v),
      );
    }
    return [...seen.values()];
  });

  readonly sizes = computed<SizeOption[]>(() => {
    const colour = this.selectedColour();
    const seen = new Map<string, SizeOption>();
    for (const variant of this.variants()) {
      for (const attr of variant.attribute_values ?? []) {
        if (!attr.color_hex && !seen.has(attr.value)) {
          seen.set(attr.value, { value: attr.value, label: attr.label, available: false });
        }
      }
    }
    for (const option of seen.values()) {
      option.available = this.variants().some(
        (v) =>
          hasAttribute(v, option.value, false) &&
          (!colour || hasAttribute(v, colour, true)) &&
          isVariantAvailable(v),
      );
    }
    return [...seen.values()];
  });

  readonly requestedVariantMissing = computed(() => {
    const requested = this.offerQuery()?.get('variant');
    return (
      !!requested &&
      !this.manuallySelected() &&
      !this.variants().some((variant) => String(variant.id) === requested)
    );
  });

  /** The variant matching the current colour/size, else the first available one. */
  readonly variant = computed<ProductVariant | undefined>(() => {
    if (this.requestedVariantMissing()) return undefined;
    const variants = this.variants();
    const requested = this.offerQuery()?.get('variant');
    const promoted =
      requested && !this.manuallySelected()
        ? variants.find((value) => String(value.id) === requested)
        : undefined;
    if (promoted) return promoted;
    const colour = this.selectedColour();
    const size = this.selectedSize();
    const product = this.product();
    if (!colour && !size) return product ? defaultVariant(product) : undefined;
    const match = variants.find(
      (v) => (!colour || hasAttribute(v, colour, true)) && (!size || hasAttribute(v, size, false)),
    );
    return match ?? (product ? defaultVariant(product) : undefined);
  });

  readonly quantity = signal(1);
  private readonly priceQuoteRefresh = signal(0);
  readonly buyerQuote = inject(BuyerPriceService).watch(
    computed(() => this.variant()?.id),
    { quantity: this.quantity, refresh: this.priceQuoteRefresh },
  );
  private readonly promotionOffers = signal<ReadonlyMap<
    number,
    ProductVariant['flash_sale']
  > | null>(null);
  private readonly advertisedFlashOffer = computed(() => {
    if (this.storefrontSettings.flashSalesAvailable() !== true) return null;
    const variant = this.variant();
    if (!variant) return null;
    const offers = this.promotionOffers();
    const offer = offers ? offers.get(variant.id) : variant.flash_sale;
    return offer && this.activeOfferTime() + this.offerClockOffset() < Date.parse(offer.ends_at)
      ? offer
      : null;
  });
  readonly flashOffer = computed(() =>
    this.buyerQuote()?.flash_applied ? this.advertisedFlashOffer() : null,
  );
  readonly showFlashSignInLink = computed(
    () => !!this.advertisedFlashOffer()?.per_buyer_limit && !this.isAuthenticated(),
  );
  readonly flashReturnUrl = computed(() => {
    const productSlug = this.product()?.slug;
    return productSlug
      ? `/product/${encodeURIComponent(productSlug)}?variant=${this.variant()?.id}`
      : '/flash';
  });
  readonly maxQuantity = computed(() => Math.min(this.stockLeft() ?? 1000, 1000));
  readonly quantityBreaks = computed(() =>
    (this.buyerQuote()?.quantity_breaks ?? []).filter((tier) => tier.min_quantity <= this.maxQuantity()),
  );

  selectQuantityBreak(minimum: number): void {
    if (minimum > this.quantity() && minimum <= this.maxQuantity()) this.quantity.set(minimum);
  }
  readonly price = computed(() => {
    const quote = this.buyerQuote();
    return (
      quote?.display_unit_amount ??
      quote?.payable_unit_amount ??
      this.variant()?.price ??
      this.product()?.price_range?.min ??
      null
    );
  });
  readonly priceCurrency = computed(() => {
    const quote = this.buyerQuote();
    return quote?.display_currency ?? quote?.payable_currency ?? this.product()?.currency;
  });
  readonly compare = computed(() => {
    const compare = this.variant()?.compare_at_price ?? null;
    const price = this.price();
    if (!price || this.priceCurrency() !== this.product()?.currency) return null;
    return savePercent(price, compare) ? compare : null;
  });
  readonly savePct = computed(() => savePercent(this.price() ?? '0', this.compare()));
  readonly available = computed(() => isVariantAvailable(this.variant()));
  private readonly client = inject(ApiClient);
  private readonly watchState = signal<{
    scope: string;
    variantId: number;
    watching: boolean;
  } | null>(null);
  private readonly currentWatch = computed(() => {
    const state = this.watchState();
    return state?.scope === this.featureAccess.scope() && state.variantId === this.variant()?.id
      ? state
      : null;
  });
  readonly watching = computed(() => this.currentWatch()?.watching === true);
  readonly watchBusy = signal(false);
  readonly stockLeft = computed(() => this.variant()?.quantity_available ?? null);
  readonly watchDisabled = computed(
    () =>
      this.watchBusy() ||
      !this.currentWatch() ||
      (!this.watching() && !this.featureAccess.isAvailable(STOCK_WATCH_SUBSCRIBE)),
  );
  readonly watchSubscribeMessage = computed(() =>
    this.stockLeft() === 0 && !this.watching()
      ? this.featureAccess.messageKey(STOCK_WATCH_SUBSCRIBE)
      : null,
  );
  readonly lowStock = computed(() => {
    const left = this.stockLeft();
    return (
      this.variant()?.stock_status === 'low_stock' || (left !== null && left > 0 && left <= 10)
    );
  });
  readonly wished = computed(() => this.wishlist.has(this.variant()?.id));
  readonly wishlistAddRestriction = computed(() =>
    this.wished() ? null : this.wishlist.addMessageKey(),
  );
  readonly rating = computed(
    () => this.summary()?.avg_rating ?? (this.product() ? ratingOf(this.product()!) : 0),
  );
  readonly reviewCount = computed(
    () => this.summary()?.review_count ?? (this.product() ? reviewCountOf(this.product()!) : 0),
  );

  /* ---------- sticky bar ---------- */
  readonly stickyVisible = signal(false);

  /* ---------- Q&A ---------- */
  readonly questions = signal<ProductQuestion[]>([]);
  readonly questionText = signal('');
  readonly asking = signal(false);

  /* ---------- reviews ---------- */
  readonly summary = signal<RatingSummary | null>(null);
  readonly reviews = signal<Review[]>([]);
  readonly reviewsTotal = signal(0);
  readonly moreReviews = signal(false);
  private reviewsPage = 1;
  private reviewRequest?: Subscription;
  readonly reviewsLoading = signal(false);
  readonly reviewFilter = signal<ReviewFilter>('all');
  readonly votedIds = signal<Set<number>>(new Set());
  readonly reportedIds = signal<Set<number>>(new Set());
  readonly reportingId = signal<number | null>(null);
  readonly reportReasons = [
    'product.reportSpam', 'product.reportAbuse', 'product.reportPersonalInfo', 'product.reportOther',
  ];
  readonly distribution = computed(() => {
    const summary = this.summary();
    const total = summary?.review_count ?? 0;
    return this.distributionRows.map((star) => {
      const count = summary?.distribution?.[String(star)] ?? 0;
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      return { star, count, pct };
    });
  });
  readonly verifiedShare = computed(() => {
    const list = this.reviews();
    if (!list.length) {
      return null;
    }
    return Math.round((list.filter((r) => r.is_verified_purchase).length / list.length) * 100);
  });

  /* ---------- rails ---------- */
  readonly boughtTogether = signal<Product[]>([]);
  readonly related = signal<Product[]>([]);

  /** Five booleans for the star row (rounded rating). */
  starFill(rating: number | null | undefined): boolean[] {
    const full = Math.max(0, Math.min(5, Math.round(rating ?? 0)));
    return [0, 1, 2, 3, 4].map((i) => i < full);
  }
  readonly initialOf = initialOf;
  readonly productImage = productImage;

  private loadRequest: Subscription | null = null;
  private refreshRequest: Subscription | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.addedTimer));
    effect(() => {
      this.storefrontSettings.flashSalesAvailable();
      untracked(() => this.refreshMerchandising('offers'));
    });
    if (this.browser) {
      const view = this.document.defaultView;
      const renewOffers = (): void => this.refreshMerchandising('offers');
      view?.addEventListener('focus', renewOffers);
      let ticks = 0;
      const timer = setInterval(() => {
        if (this.document.visibilityState !== 'visible') return;
        const hadOffer = !!this.advertisedFlashOffer();
        this.activeOfferTime.set(Date.now());
        if ((hadOffer && !this.advertisedFlashOffer()) || ++ticks % 30 === 0)
          this.refreshMerchandising('offers');
      }, 1000);
      this.destroyRef.onDestroy(() => {
        clearInterval(timer);
        view?.removeEventListener('focus', renewOffers);
      });
    }
    effect(() => {
      const product = this.product();
      if (product) this.metadata.apply({ kind: 'product', content: product, seo: product.seo });
    });
    effect(() => {
      const id = this.offerQuery()?.get('variant');
      const product = this.product();
      if (!product || !id) return;
      this.manuallySelected.set(false);
      const requested = product.variants?.find((variant) => String(variant.id) === id);
      if (!requested) return;
      this.selectedColour.set(
        requested.attribute_values?.find((attr) => !!attr.color_hex)?.value ?? null,
      );
      this.selectedSize.set(
        requested.attribute_values?.find((attr) => !attr.color_hex)?.value ?? null,
      );
      this.quantity.set(1);
    });
    let lastViewerKey: string | undefined;
    effect(() => {
      this.preferences.language();
      this.preferences.currencyId();
      const slug = this.slug().get('slug');
      const viewerKey = JSON.stringify([slug, this.isAuthenticated(), this.session.customer()?.id]);
      untracked(() => {
        const retain = viewerKey === lastViewerKey && this.product() !== null;
        lastViewerKey = viewerKey;
        this.load(slug, retain);
      });
    });

    effect((cleanup) => {
      const variantId = this.variant()?.id;
      const scope = this.featureAccess.scope();
      this.watchState.set(null);
      if (!variantId || !scope) return;
      const sub = this.client
        .get<{ watching: boolean }>(`storefront/stock-watches/${variantId}`)
        .subscribe({
          next: (data) =>
            this.watchState.set({ scope, variantId, watching: data?.watching === true }),
          error: () => this.watchState.set(null),
        });
      cleanup(() => sub.unsubscribe());
    });

    // Re-run the reviews query when the filter chip changes.
    effect(() => {
      const filter = this.reviewFilter();
      const product = this.product();
      untracked(() => {
        if (product) {
          this.loadReviews(product.id, filter);
        }
      });
    });
  }

  /* ---------- gallery events ---------- */
  selectImage(index: number): void {
    if (index === this.activeImage()) {
      return;
    }
    this.activeImage.set(index);
  }

  /* ---------- variant events ---------- */
  pickColour(option: ColourOption): void {
    this.manuallySelected.set(true);
    this.quantity.set(1);
    this.selectedColour.set(this.selectedColour() === option.value ? null : option.value);
    const size = this.selectedSize();
    if (size && !this.sizes().find((s) => s.value === size)?.available) {
      this.selectedSize.set(null);
    }
  }

  pickSize(option: SizeOption): void {
    if (!option.available) {
      return;
    }
    this.manuallySelected.set(true);
    this.quantity.set(1);
    this.selectedSize.set(this.selectedSize() === option.value ? null : option.value);
  }

  step(delta: number): void {
    const max = this.maxQuantity();
    this.quantity.set(Math.min(Math.max(1, this.quantity() + delta), Math.max(1, max)));
  }

  /* ---------- commerce ---------- */
  toggleStockWatch(): void {
    const current = this.currentWatch();
    if (!current || this.watchDisabled()) return;
    const { scope, variantId, watching } = current;
    this.watchBusy.set(true);
    const path = `storefront/stock-watches/${variantId}`;
    const action = watching
      ? this.client.delete<{ watching: boolean }>(path)
      : this.client.put<{ watching: boolean }>(path);
    action
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.watchBusy.set(false)),
      )
      .subscribe({
        next: (data) => {
          if (scope === this.featureAccess.scope() && variantId === this.variant()?.id) {
            this.watchState.set({ scope, variantId, watching: data?.watching === true });
          }
        },
        error: (error: unknown) => {
          if (
            !watching &&
            this.featureAccess.refreshAfterDenial(error, STOCK_WATCH_SUBSCRIBE, scope)
          ) {
            return;
          }
          if (scope === this.featureAccess.scope()) {
            this.toast.show('discovery.watchFailed', { tone: 'danger' });
          }
        },
      });
  }

  addToCart(): void {
    const variant = this.variant();
    if (
      !variant ||
      !this.available() ||
      this.adding() ||
      this.purchasesPaused() ||
      this.quantity() > this.maxQuantity()
    ) {
      return;
    }
    clearTimeout(this.addedTimer);
    this.added.set(false);
    this.adding.set(true);
    this.cart
      .add(variant.id, this.quantity())
      .pipe(
        finalize(() => this.adding.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.added.set(true);
          this.addedTimer = setTimeout(() => this.added.set(false), 2200);
          this.toast.show('product.added', { tone: 'success' });
        },
        error: () => undefined,
      });
  }

  toggleWishlist(): void {
    const variant = this.variant();
    if (!variant) {
      return;
    }
    if (!this.session.isAuthenticated()) {
      this.guestSheet.show('wishlist');
      return;
    }
    this.wishlist.toggle(variant.id);
  }

  openSizeGuide(): void {
    const tpl = this.sizeGuideTpl();
    if (tpl) {
      this.drawer.open(tpl, undefined, this.translate.instant('product.sizeGuide'));
    }
  }

  protected reviewImageUrl({ url, variants }: ReviewImage): string | null {
    return url ?? variants?.[0]?.url ?? null;
  }

  openImage(url: string): void {
    const image = this.gallery().find((candidate) => candidate.url === url);
    this.lightbox.open(url, image?.alt ?? this.product()?.name ?? '', image?.sources);
  }

  /* ---------- Q&A ---------- */
  onQuestionInput(event: Event): void {
    this.questionText.set((event.target as HTMLInputElement).value);
  }

  ask(): void {
    const product = this.product();
    const text = this.questionText().trim();
    if (!product || !text) {
      return;
    }
    if (!this.session.isAuthenticated()) {
      this.guestSheet.show('account');
      return;
    }
    const scope = this.featureAccess.scope();
    if (!scope || !this.featureAccess.isAvailable(QUESTION_ASK) || this.asking()) {
      return;
    }
    this.asking.set(true);
    this.catalog
      .askQuestion(product.id, text)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.asking.set(false)),
      )
      .subscribe({
        next: (question) => {
          if (scope !== this.featureAccess.scope() || product.id !== this.product()?.id) {
            return;
          }
          this.questions.update((list) => [
            question ?? { id: Date.now(), question: text, created_at: new Date().toISOString() },
            ...list,
          ]);
          this.questionText.set('');
          this.toast.show('product.questionSent', { tone: 'success' });
        },
        error: (error: unknown) =>
          this.featureAccess.refreshAfterDenial(error, QUESTION_ASK, scope),
      });
  }

  /* ---------- reviews ---------- */
  setReviewFilter(filter: ReviewFilter): void {
    this.reviewFilter.set(filter);
  }

  vote(review: Review): void {
    const product = this.product();
    if (!product || this.votedIds().has(review.id)) {
      return;
    }
    if (!this.session.isAuthenticated()) {
      this.guestSheet.show('account');
      return;
    }
    const scope = this.featureAccess.scope();
    if (!scope || !this.featureAccess.isAvailable(REVIEW_VOTE)) {
      return;
    }
    this.catalog
      .vote(product.id, review.id, true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          if (scope !== this.featureAccess.scope() || product.id !== this.product()?.id) {
            return;
          }
          this.votedIds.update((set) => new Set(set).add(review.id));
          this.reviews.update((list) =>
            list.map((r) =>
              r.id === review.id
                ? { ...r, helpful_count: updated?.helpful_count ?? r.helpful_count + 1 }
                : r,
            ),
          );
        },
        error: (error: unknown) => this.featureAccess.refreshAfterDenial(error, REVIEW_VOTE, scope),
      });
  }

  hasVoted(review: Review): boolean {
    return this.votedIds().has(review.id);
  }

  reportReview(review: Review, value: string): void {
    const product = this.product();
    const reason = Number(value);
    if (!product || !this.isAuthenticated() || this.reportingId() !== null
      || this.reportedIds().has(review.id) || !this.reportReasons[reason - 1]) return;

    this.reportingId.set(review.id);
    this.catalog.reportReview(product.id, review.id, reason)
      .pipe(finalize(() => this.reportingId.set(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.reportedIds.update((ids) => new Set(ids).add(review.id));
          this.toast.show('product.reportSent', { tone: 'success' });
        },
        error: () => this.toast.show('product.reportFailed', { tone: 'danger' }),
      });
  }

  /** Both refresh triggers read the same detail document. Only the latest may update this page. */
  private refreshMerchandising(trigger: 'offers' | 'banners'): void {
    const product = this.product();
    if (!product || this.loading()) return;
    if (trigger === 'offers') this.priceQuoteRefresh.update((value) => value + 1);
    this.refreshRequest?.unsubscribe();
    this.refreshRequest = this.catalog
      .product(product.slug, new HttpContext().set(INLINE_READ_ERRORS, true))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          if (product !== this.product()) return;
          if (!updated || updated.id !== product.id) {
            this.showUnavailable(404);
            return;
          }
          const latest = new Map(
            updated.variants?.map((variant) => [variant.id, variant.flash_sale]),
          );
          this.promotionOffers.set(latest);
          this.setBanners(updated);
          this.syncOfferClock(updated);
        },
        error: (error) => {
          if (product === this.product()) this.handleReadError(error, 'refresh');
        },
      });
  }

  private syncOfferClock(product: Product | undefined): void {
    const offer = product?.variants?.find((variant) => variant.flash_sale)?.flash_sale;
    const timestamp = Date.parse(offer?.server_time ?? '');
    this.activeOfferTime.set(Date.now());
    this.offerClockOffset.set(Number.isFinite(timestamp) ? timestamp - Date.now() : 0);
  }

  private setBanners(product: StorefrontProduct): void {
    this.bannerSchedule.set(product.banner_schedule);
    this.publishedSideBanners.set(product.banners?.product_page_side ?? []);
  }

  /* ---------- loading ---------- */
  retry(): void {
    if (this.canRetry()) this.load(this.slug().get('slug'), false);
  }

  private resetProduct(): void {
    if (this.product()) {
      // These overlays live in the layout and outlast the product template.
      this.lightbox.close();
      const guide = this.sizeGuideTpl();
      if (guide && this.drawer.template() === guide) this.drawer.close();
    }
    this.product.set(null);
    this.promotionOffers.set(null);
    this.publishedSideBanners.set([]);
    this.bannerSchedule.set(undefined);
    this.activeImage.set(0);
    this.manuallySelected.set(false);
    this.selectedColour.set(null);
    this.selectedSize.set(null);
    this.quantity.set(1);
    this.questions.set([]);
    this.reviewRequest?.unsubscribe();
    this.reviewsLoading.set(false);
    this.moreReviews.set(false);
    this.reviews.set([]);
    this.summary.set(null);
    this.boughtTogether.set([]);
    this.related.set([]);
  }

  private load(slug: string | null, retain: boolean): void {
    this.loadRequest?.unsubscribe();
    this.refreshRequest?.unsubscribe();
    if (!slug) {
      this.showUnavailable();
      return;
    }
    this.loading.set(true);
    this.notFound.set(false);
    if (!retain) {
      if (this.product()) this.metadata.hideProduct();
      this.resetProduct();
    }

    const request = (this.loadRequest = new Subscription());
    request.add(
      this.catalog
        .product(slug, new HttpContext().set(INLINE_READ_ERRORS, true))
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (product) => {
            this.loading.set(false);
            if (!product) {
              this.showUnavailable(404);
              return;
            }
            this.syncOfferClock(product);
            this.promotionOffers.set(null);
            this.product.set(product);
            this.setBanners(product);
            this.loadSecondary(product, request);
          },
          error: (error) => this.handleReadError(error, retain ? 'reload' : 'initial'),
        }),
    );
  }

  private handleReadError(
    error: { status?: number; statusCode?: number } | null,
    source: 'initial' | 'reload' | 'refresh',
  ): void {
    this.loading.set(false);
    const status = error?.statusCode ?? error?.status ?? 0;
    if ([0, 408, 425, 429].includes(status) || status >= 500) {
      if (source === 'reload') this.toast.show('errors.generic', { tone: 'danger' });
      if (source === 'refresh') this.promotionOffers.set(new Map());
      return;
    }
    this.showUnavailable(status);
  }

  private showUnavailable(status?: number): void {
    this.loadRequest?.unsubscribe();
    this.refreshRequest?.unsubscribe();
    this.resetProduct();
    this.metadata.hideProduct();
    this.notFound.set(status !== 404);
    this.loading.set(status === 404);
    if (status !== 404) return;
    this.loadRequest = this.redirects.follow()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result !== 'redirected') {
          this.loading.set(false);
          this.notFound.set(true);
        }
      });
  }

  private loadSecondary(product: Product, request: Subscription): void {
    const id = product.id;
    const related = (items: Product[]) => items.filter((item) => item.id !== id).slice(0, 4);
    if (product.rating_summary) this.summary.set(product.rating_summary);
    if (product.related_products) this.related.set(related(product.related_products));

    request.add(
      this.catalog
        .trackView(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ error: () => undefined }),
    );
    request.add(
      this.catalog
        .reviewSummary(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (summary) => {
            if (summary) this.summary.set(summary);
          },
          error: () => undefined,
        }),
    );
    request.add(
      this.catalog
        .questions(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (page) => this.questions.set(page.items),
          error: () => undefined,
        }),
    );
    request.add(
      this.catalog
        .boughtTogether(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (items) => this.boughtTogether.set(related(items)),
          error: () => undefined,
        }),
    );
    request.add(
      this.catalog
        .related(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (items) => {
            if (items.length) this.related.set(related(items));
          },
          error: () => undefined,
        }),
    );
  }

  showMoreReviews(): void {
    const product = this.product();
    if (product && this.moreReviews() && !this.reviewsLoading()) {
      this.loadReviews(product.id, this.reviewFilter(), this.reviewsPage + 1);
    }
  }

  private loadReviews(productId: number, filter: ReviewFilter, pageNumber = 1): void {
    this.reviewRequest?.unsubscribe();
    this.reviewsLoading.set(true);
    this.reviewRequest = this.catalog
      .reviews(productId, {
        rating: filter === 'five' ? 5 : undefined,
        maximumRating: filter === 'critical' ? 3 : undefined,
        hasPhotos: filter === 'photos' ? true : undefined,
        isVerifiedPurchase: filter === 'verified' ? true : undefined,
        page: pageNumber,
        per_page: 10,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.reviews.update((previous) =>
            pageNumber === 1 ? page.items : [...previous, ...page.items],
          );
          this.reviewsPage = page.pagination.current_page;
          this.moreReviews.set(this.reviewsPage < page.pagination.last_page);
          this.reviewsTotal.set(page.pagination.total);
          this.reviewsLoading.set(false);
        },
        error: () => {
          this.reviewsLoading.set(false);
        },
      });
  }
}

function hasAttribute(variant: ProductVariant, value: string, colour: boolean): boolean {
  return (variant.attribute_values ?? []).some(
    (attr: AttributeValue) => attr.value === value && (colour ? !!attr.color_hex : !attr.color_hex),
  );
}
