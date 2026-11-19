import { MeasuredProductViewDirective } from '@core/measurement/measured-product-view.directive';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { DOCUMENT, DatePipe, DecimalPipe, isPlatformBrowser } from '@angular/common';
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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
  Check,
  Heart,
  LucideAngularModule,
  Minus,
  PackageCheck,
  Plus,
  RotateCcw,
  Sparkles,
  ThumbsUp,
  Truck,
} from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { CatalogApi } from '@core/api/catalog.api';
import { ApiClient } from '@core/api/api-client.service';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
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
import { ProductQuestion, Review } from '@domain/models/engagement.model';
import {
  DrawerService,
  GuestSheetService,
  LightboxService,
  ProductCardComponent,
  SkeletonComponent,
  StatusBadgeComponent,
} from '@shared/components';
import { StickyCtaDirective } from '@shared/effects';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { NotFoundComponent } from '../not-found/not-found.component';
import {
  defaultVariant,
  initialOf,
  isVariantAvailable,
  productGradient,
  productImage,
  ratingOf,
  reviewCountOf,
  savePercent,
  stars,
} from '../catalog-common/product-view';

interface GalleryImage {
  url: string;
  alt: string;
  gradient: string;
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
    DatePipe,
    DecimalPipe,
    RouterLink,
    TranslatePipe,
    MoneyPipe,
    ProductCardComponent,
    SkeletonComponent,
    StatusBadgeComponent,
    NotFoundComponent,
    StickyCtaDirective,
    LucideAngularModule,
  ],
  providers: [
    provideLucideIcons({
      Check,
      Heart,
      Minus,
      Plus,
      PackageCheck,
      Truck,
      RotateCcw,
      Sparkles,
      ThumbsUp,
    }),
  ],
  templateUrl: './product.component.html',
  styleUrl: './product.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductComponent {
  private readonly preferences = inject(PreferencesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly offerQuery = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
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
  readonly loading = signal(true);
  readonly notFound = signal(false);

  /* ---------- gallery ---------- */
  readonly gallery = computed<GalleryImage[]>(() => {
    const product = this.product();
    if (!product) {
      return [];
    }
    const urls = (product.images ?? []).map((img) => img.url).filter((u): u is string => !!u);
    const variantUrls = (product.variants ?? [])
      .map((v) => v.image_url)
      .filter((u): u is string => !!u);
    const all = [...new Set([...urls, ...variantUrls])];
    if (all.length === 0) {
      all.push(productImage(product));
    }
    return all.slice(0, 6).map((url, i) => ({
      url,
      alt: product.images?.[i]?.alt_text ?? product.name,
      gradient: productGradient(product, product.id + i),
    }));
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
    return !!requested && !this.manuallySelected() && !this.variants().some((variant) => String(variant.id) === requested);
  });

  /** The variant matching the current colour/size, else the first available one. */
  readonly variant = computed<ProductVariant | undefined>(() => {
    if (this.requestedVariantMissing()) return undefined;
    const variants = this.variants();
    const requested = this.offerQuery()?.get('variant');
    const promoted = requested && !this.manuallySelected() ? variants.find((value) => String(value.id) === requested) : undefined;
    if (promoted) return promoted;
    const colour = this.selectedColour();
    const size = this.selectedSize();
    const match = variants.find(
      (v) => (!colour || hasAttribute(v, colour, true)) && (!size || hasAttribute(v, size, false)),
    );
    const product = this.product();
    return match ?? (product ? defaultVariant(product) : undefined);
  });

  readonly quantity = signal(1);
  private readonly promotionOffers = signal<ReadonlyMap<number, ProductVariant['flash_sale']> | null>(null);
  readonly flashOffer = computed(() => {
    const variant = this.variant();
    if (!variant) return null;
    const offers = this.promotionOffers();
    const offer = offers ? offers.get(variant.id) : variant.flash_sale;
    return offer && this.activeOfferTime() + this.offerClockOffset() < Date.parse(offer.ends_at) ? offer : null;
  });
  readonly flashSignInRequired = computed(() => !!this.flashOffer()?.per_buyer_limit && !this.isAuthenticated());
  readonly flashReturnUrl = computed(() => {
    const productSlug = this.product()?.slug;
    return productSlug ? `/product/${encodeURIComponent(productSlug)}?variant=${this.variant()?.id}` : '/flash';
  });
  readonly maxQuantity = computed(() => Math.min(
    this.stockLeft() ?? 99,
    this.flashOffer()?.remaining_stock ?? 99,
    this.flashOffer()?.per_buyer_limit ?? 99,
  ));
  readonly price = computed(() => this.flashOffer()?.sale_price ?? this.variant()?.price ?? this.product()?.price_range?.min ?? '0');
  readonly compare = computed(() => this.flashOffer()?.regular_price ?? this.variant()?.compare_at_price ?? null);
  readonly savePct = computed(() => savePercent(this.price(), this.compare()));
  readonly available = computed(() => isVariantAvailable(this.variant()));
  private readonly client = inject(ApiClient);
  private readonly watchState = signal<{ scope: string; variantId: number; watching: boolean } | null>(
    null,
  );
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
  readonly points = computed(() => Math.max(0, Math.round(Number(this.price()) / 10)));
  readonly wished = computed(() => this.wishlist.has(this.variant()?.id));
  readonly wishlistAddRestriction = computed(() =>
    this.wished() ? null : this.wishlist.addMessageKey(),
  );
  readonly rating = computed(() => (this.product() ? ratingOf(this.product()!) : 0));
  readonly reviewCount = computed(() => (this.product() ? reviewCountOf(this.product()!) : 0));
  readonly deliveryWindow = computed(() => {
    const from = new Date();
    from.setDate(from.getDate() + 2);
    const to = new Date();
    to.setDate(to.getDate() + 4);
    return { from, to };
  });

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

  readonly stars = stars;
  readonly initialOf = initialOf;
  readonly productImage = productImage;

  private loadRequest: Subscription | null = null;
  private promotionRequest: Subscription | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.addedTimer));
    if (this.browser) {
      const view = this.document.defaultView;
      const renewOffers = (): void => this.refreshPromotions();
      view?.addEventListener('focus', renewOffers);
      let ticks = 0;
      const timer = setInterval(() => {
        if (this.document.visibilityState !== 'visible') return;
        const hadOffer = !!this.flashOffer();
        this.activeOfferTime.set(Date.now());
        if ((hadOffer && !this.flashOffer()) || ++ticks % 30 === 0) this.refreshPromotions();
      }, 1000);
      this.destroyRef.onDestroy(() => {
        clearInterval(timer);
        view?.removeEventListener('focus', renewOffers);
      });
    }
    effect(() => {
      const id = this.offerQuery()?.get('variant');
      const product = this.product();
      if (!product || !id) return;
      this.manuallySelected.set(false);
      const requested = product.variants?.find((variant) => String(variant.id) === id);
      if (!requested) return;
      this.selectedColour.set(requested.attribute_values?.find((attr) => !!attr.color_hex)?.value ?? null);
      this.selectedSize.set(requested.attribute_values?.find((attr) => !attr.color_hex)?.value ?? null);
      this.quantity.set(1);
    });
    effect(() => {
      this.preferences.language();
      this.preferences.currencyId();
      const slug = this.slug().get('slug');
      untracked(() => this.load(slug));
    });

    effect((cleanup) => {
      const variantId = this.variant()?.id;
      const scope = this.featureAccess.scope();
      this.watchState.set(null);
      if (!variantId || !scope) return;
      const sub = this.client.get<{ watching: boolean }>(`storefront/stock-watches/${variantId}`).subscribe({
        next: (data) => this.watchState.set({ scope, variantId, watching: data?.watching === true }),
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
    const action = watching ? this.client.delete<{watching: boolean}>(path) : this.client.put<{watching: boolean}>(path);
    action.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.watchBusy.set(false))).subscribe({
      next: (data) => {
        if (scope === this.featureAccess.scope() && variantId === this.variant()?.id) {
          this.watchState.set({ scope, variantId, watching: data?.watching === true });
        }
      },
      error: (error: unknown) => {
        if (!watching && this.featureAccess.refreshAfterDenial(error, STOCK_WATCH_SUBSCRIBE, scope)) {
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
    if (!variant || !this.available() || this.adding() || this.purchasesPaused() || this.flashSignInRequired() || this.quantity() > this.maxQuantity()) {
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
      this.guestSheet.show();
      return;
    }
    this.wishlist.toggle(variant.id);
  }

  openSizeGuide(): void {
    const tpl = this.sizeGuideTpl();
    if (tpl) {
      this.drawer.open(tpl);
    }
  }

  openImage(url: string): void {
    this.lightbox.open(url, this.product()?.name ?? '');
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
      this.guestSheet.show();
      return;
    }
    const scope = this.featureAccess.scope();
    if (!scope || !this.featureAccess.isAvailable(QUESTION_ASK) || this.asking()) {
      return;
    }
    this.asking.set(true);
    this.catalog
      .askQuestion(product.id, text)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.asking.set(false)))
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
        error: (error: unknown) => this.featureAccess.refreshAfterDenial(error, QUESTION_ASK, scope),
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
      this.guestSheet.show();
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

  private refreshPromotions(): void {
    const product = this.product();
    if (!product || this.loading()) return;
    this.promotionRequest?.unsubscribe();
    this.promotionRequest = this.catalog.product(product.slug).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        if (updated?.id !== this.product()?.id) return;
        const latest = new Map(updated?.variants?.map((variant) => [variant.id, variant.flash_sale]));
        this.promotionOffers.set(latest);
        this.syncOfferClock(updated);
      },
      error: () => undefined,
    });
  }

  private syncOfferClock(product: Product | undefined): void {
    const offer = product?.variants?.find((variant) => variant.flash_sale)?.flash_sale;
    const timestamp = Date.parse(offer?.server_time ?? '');
    this.activeOfferTime.set(Date.now());
    this.offerClockOffset.set(Number.isFinite(timestamp) ? timestamp - Date.now() : 0);
  }

  /* ---------- loading ---------- */
  private load(slug: string | null): void {
    this.loadRequest?.unsubscribe();
    this.promotionRequest?.unsubscribe();
    this.promotionOffers.set(null);
    this.loading.set(true);
    this.notFound.set(false);
    this.product.set(null);
    this.activeImage.set(0);
    this.manuallySelected.set(false);
    this.selectedColour.set(null);
    this.selectedSize.set(null);
    this.quantity.set(1);
    this.questions.set([]);
    this.reviews.set([]);
    this.summary.set(null);
    this.boughtTogether.set([]);
    this.related.set([]);

    if (!slug) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }

    this.loadRequest = this.catalog
      .product(slug)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (product) => {
          this.loading.set(false);
          if (!product) {
            this.notFound.set(true);
            return;
          }
          this.syncOfferClock(product);
          this.product.set(product);
          this.loadSecondary(product);
        },
        error: () => {
          // 404 (unknown or cross-tenant slug) renders inline; other statuses are already toasted by the interceptor.
          this.loading.set(false);
          this.notFound.set(true);
        },
      });
  }

  private loadSecondary(product: Product): void {
    const id = product.id;
    this.catalog
      .trackView(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ error: () => undefined });

    forkJoin({
      summary: this.catalog.reviewSummary(id).pipe(catchError(() => of(undefined))),
      questions: this.catalog.questions(id).pipe(catchError(() => of(null))),
      together: this.catalog.boughtTogether(id).pipe(catchError(() => of([] as Product[]))),
      related: this.catalog.related(id).pipe(catchError(() => of([] as Product[]))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ summary, questions, together, related }) => {
        this.summary.set(summary ?? product.rating_summary ?? null);
        this.questions.set(questions?.items ?? []);
        this.boughtTogether.set(together.filter((p) => p.id !== id).slice(0, 4));
        const fallbackRelated = product.related_products ?? [];
        this.related.set(
          (related.length ? related : fallbackRelated).filter((p) => p.id !== id).slice(0, 4),
        );
      });
  }

  showMoreReviews(): void {
    const product = this.product();
    if (product && this.moreReviews() && !this.reviewsLoading()) {
      this.loadReviews(product.id, this.reviewFilter(), this.reviewsPage + 1);
    }
  }

  private loadReviews(productId: number, filter: ReviewFilter, pageNumber = 1): void {
    this.reviewRequest?.unsubscribe();
    if (pageNumber === 1) {
      this.moreReviews.set(false);
      this.reviews.set([]);
    }
    this.reviewsLoading.set(true);
    this.reviewRequest = this.catalog
      .reviews(productId, {
        rating: filter === 'five' ? 5 : undefined,
        isVerifiedPurchase: filter === 'verified' ? true : undefined,
        page: pageNumber,
        per_page: 10,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          let list = page.items;
          if (filter === 'photos') {
            list = list.filter((r) => (r.images?.length ?? 0) > 0);
          } else if (filter === 'critical') {
            list = list.filter((r) => r.rating <= 3);
          }
          this.reviews.update(previous => pageNumber === 1 ? list : [...previous, ...list]);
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
