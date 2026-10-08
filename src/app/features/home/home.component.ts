import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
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
  Sparkles,
} from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';

import { CatalogApi } from '@core/api/catalog.api';
import { StorefrontApi } from '@core/api/storefront.api';
import { SessionStore } from '@core/auth/session.store';
import { PLACEHOLDER, gradientFor, photoUrl } from '@core/placeholders';
import { Category, FlashSale, Product, RecommendedProduct, VendorSummary } from '@domain/models/catalog.model';
import { StorefrontHome } from '@domain/models/storefront.model';
import { ProductCardComponent, SectionHeadComponent, SkeletonComponent } from '@shared/components';
import {
  CountUpDirective,
  MagneticDirective,
  PeekDirective,
  RevealDirective,
  RevealStaggerDirective,
  ScrollService,
  WordsDirective,
} from '@shared/effects';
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

/** One fanned card in the hero deck: rotation, x offset, stack index and parallax depth. */
interface DeckCard {
  product: Product;
  r: number;
  x: number;
  i: number;
  d: number;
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

const DECK_LAYOUT: readonly [number, number][] = [
  [-14, -150],
  [9, 160],
  [-3, 0],
];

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
    SectionHeadComponent,
    SkeletonComponent,
    RevealDirective,
    RevealStaggerDirective,
    WordsDirective,
    MagneticDirective,
    CountUpDirective,
    PeekDirective,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowRight, ArrowLeft, ArrowDown, ArrowUpRight, ReceiptText, RotateCcw, CreditCard, Sparkles})],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent {
  private readonly storefront = inject(StorefrontApi);
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly scroll = inject(ScrollService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly railRef = viewChild<ElementRef<HTMLElement>>('hrail');
  private readonly chapterRefs = viewChildren<ElementRef<HTMLElement>>('chapter');

  /* ---------- data ---------- */
  readonly home = signal<StorefrontHome | null>(null);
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
      const [r, x] = DECK_LAYOUT[i] ?? [0, 0];
      return { product, r, x, i, d: (i + 1) * 0.6 };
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
    return names.length ? [...names, ...names] : [];
  });

  readonly departments = computed<Department[]>(() => {
    const categories = this.apiCategories();
    const featuredCategory = this.home()?.featured_category ?? null;
    if (categories && categories.length) {
      const list = categories.slice(0, 7);
      return list.map((c, i) => ({
        id: c.id,
        nameKey: null,
        name: c.name,
        count: c.products_count ?? null,
        searchTerm: c.name,
        image: photoUrl(c.image_url, 'categories', c.id ?? i),
        gradient: gradientFor(c.id ?? i),
      }));
    }
    const statics: Department[] = STATIC_DEPARTMENTS.map((d, i) => ({
      id: null,
      nameKey: `home.dept.${d.key}`,
      name: null,
      count: null,
      searchTerm: d.search,
      image: photoUrl(null, 'categories', i),
      gradient: gradientFor(i),
    }));
    if (featuredCategory) {
      statics.unshift({
        id: featuredCategory.id,
        nameKey: null,
        name: featuredCategory.name,
        count: featuredCategory.products?.length ?? null,
        searchTerm: featuredCategory.name,
        image: productImage(featuredCategory.products?.[0], featuredCategory.id),
        gradient: gradientFor(featuredCategory.id),
      });
    }
    return statics.slice(0, 7);
  });

  readonly flashItems = computed(() => {
    const sale = this.flash();
    if (!sale) {
      return [];
    }
    return sale.products.slice(0, 3).map((item) => {
      const limit = item.stock_limit || 0;
      const remaining = Math.max(0, item.remaining_stock ?? 0);
      const claimed = limit > 0 ? Math.round(((limit - remaining) / limit) * 100) : 0;
      return { item, claimed: Math.min(100, Math.max(0, claimed)), remaining };
    });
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

  /* ---------- hero motion ---------- */
  private readonly pointer = signal({ nx: 0, ny: 0 });
  readonly glowTranslate = computed(() => `${this.pointer().nx * 40}px ${this.pointer().ny * 30}px`);
  readonly bodyTransform = computed(() => `translateY(${this.scroll.y() * 0.18}px)`);
  readonly bodyOpacity = computed(() => Math.max(0, 1 - this.scroll.y() / 650));
  readonly deckTranslate = computed(() => `0 ${this.scroll.y() * -0.12}px`);

  deckOffset(card: DeckCard): { px: string; py: string } {
    const { nx, ny } = this.pointer();
    return { px: `${nx * -28 * card.d}px`, py: `${ny * -18 * card.d}px` };
  }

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
  readonly wall = Array.from({ length: 6 }, (_, i) => i);
  readonly trustRows = [
    { icon: 'receipt-text', key: 'invoice' },
    { icon: 'rotate-ccw', key: 'returns' },
    { icon: 'credit-card', key: 'pay' },
    { icon: 'sparkles', key: 'points' },
  ];
  readonly storyImage = PLACEHOLDER.story;

  readonly pad2 = pad2;
  readonly productPrice = productPrice;
  readonly productImage = productImage;
  readonly productGradient = productGradient;
  readonly recommendedImage = recommendedImage;
  readonly initialOf = initialOf;

  constructor() {
    this.load();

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

    const timer = setInterval(() => this.tickCountdown(), 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  /* ---------- events ---------- */
  onStagePointer(event: PointerEvent): void {
    const stage = this.stageRef()?.nativeElement;
    if (!stage) {
      return;
    }
    const rect = stage.getBoundingClientRect();
    this.pointer.set({
      nx: (event.clientX - rect.left) / rect.width - 0.5,
      ny: (event.clientY - rect.top) / rect.height - 0.5,
    });
  }

  onStageLeave(): void {
    this.pointer.set({ nx: 0, ny: 0 });
  }

  scrollRail(direction: 1 | -1): void {
    const rail = this.railRef()?.nativeElement;
    rail?.scrollBy({ left: direction * rail.clientWidth * 0.6, behavior: 'smooth' });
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

  /* ---------- helpers ---------- */
  flashProductImage(index: number): string {
    const item = this.flashItems()[index]?.item;
    return productImage(item?.product, item?.variant_id ?? index);
  }

  private load(): void {
    this.storefront
      .home()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (home) => this.home.set(home ?? null), error: () => this.home.set(null) });

    this.catalog
      .products({ sort: 'newest', per_page: 8 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.newest.set(page.items);
          this.newestTotal.set(page.pagination.total);
          this.newestLoading.set(false);
        },
        error: () => this.newestLoading.set(false),
      });

    this.catalog
      .flashSale()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (sale) => {
          this.flash.set(sale && sale.products?.length ? sale : null);
          this.tickCountdown();
        },
        error: () => this.flash.set(null),
      });

    this.catalog
      .trending()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (items) => this.trending.set(items.slice(0, 4)), error: () => this.trending.set([]) });

    if (this.session.isAuthenticated()) {
      this.catalog
        .vendors()
        .pipe(takeUntilDestroyed(this.destroyRef))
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
                since: vendor.approved_since ? new Date(vendor.approved_since).getFullYear().toString() : null,
              })),
            ),
          error: () => this.apiVendors.set(null),
        });

      this.catalog
        .categoriesTree()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (tree) => this.apiCategories.set(tree), error: () => this.apiCategories.set(null) });
    }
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

  private tickCountdown(): void {
    const sale = this.flash();
    if (!sale) {
      return;
    }
    const remaining = Math.max(0, Math.floor((new Date(sale.ends_at).getTime() - Date.now()) / 1000));
    const h = String(Math.floor(remaining / 3600)).padStart(2, '0');
    const m = String(Math.floor((remaining % 3600) / 60)).padStart(2, '0');
    const s = String(remaining % 60).padStart(2, '0');
    const current = this.flashCountdown();
    if (current.h !== h || current.m !== m || current.s !== s) {
      this.flashCountdown.set({ h, m, s });
    }
  }
}
