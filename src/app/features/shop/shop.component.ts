import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, debounceTime, distinctUntilChanged, map, of, switchMap, catchError } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { SessionStore } from '@core/auth/session.store';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontMetadataService } from '@core/seo/storefront-metadata.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { Brand, Category, Product, ProductFacets, RecommendedProduct, Vendor } from '@domain/models/catalog.model';
import { EmptyStateComponent, ProductCardComponent, SkeletonComponent } from '@shared/components';
import { FocusTrapDirective } from '@shared/effects';
import { IconComponent } from '@shared/icons';
import { vendorsFromProducts } from '../catalog-common/product-view';
import { recommendedToProduct } from '../commerce-common/product-adapters';
import { indexTree } from './category-tree';
import { CategoryTreeComponent } from './filters/category-tree.component';
import { ChecklistItem, FilterChecklistComponent } from './filters/filter-checklist.component';
import { FilterSearchComponent } from './filters/filter-search.component';
import { FilterSectionComponent } from './filters/filter-section.component';
import { PriceChange, PriceRangeComponent } from './filters/price-range.component';
import { SortMenuComponent } from './filters/sort-menu.component';
import {
  EMPTY_FILTERS,
  PriceLimits,
  SHOP_PAGE_SIZE,
  SHOP_RATINGS,
  SHOP_SORTS,
  ShopFilterPatch,
  ShopFilters,
  ShopIdKey,
  ShopSort,
  activeFilterCount,
  filterKey,
  filtersFromParams,
  filtersToParams,
  filtersToRequest,
  toggleId,
} from './shop-filters';
import { ActiveChip, buildChips } from './shop-chips';

@Component({
  selector: 'app-shop',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCardComponent,
    SkeletonComponent,
    EmptyStateComponent,
    IconComponent,
    FocusTrapDirective,
    FilterSectionComponent,
    FilterSearchComponent,
    FilterChecklistComponent,
    CategoryTreeComponent,
    PriceRangeComponent,
    SortMenuComponent,
  ],
  templateUrl: './shop.component.html',
  styleUrl: './shop.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closeSheet()' },
})
export class ShopComponent {
  private readonly preferences = inject(PreferencesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly catalog = inject(CatalogApi);
  private readonly metadata = inject(StorefrontMetadataService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly sheetClose = viewChild<ElementRef<HTMLButtonElement>>('sheetClose');
  private readonly sheetEl = viewChild<ElementRef<HTMLElement>>('sheet');
  private readonly scrimEl = viewChild<ElementRef<HTMLElement>>('scrim');
  /** Marks where the sheet lives while it is portalled to <body>. */
  private sheetAnchor: Comment | null = null;

  readonly sorts = SHOP_SORTS;
  readonly ratingOptions = SHOP_RATINGS;
  /** Star positions drawn in each rating row (filled up to the row's score). */
  readonly starSlots = [1, 2, 3, 4, 5] as const;
  readonly isAuthenticated = this.session.isAuthenticated;
  readonly pageSize = SHOP_PAGE_SIZE;
  readonly quickFilters = inject(StorefrontSettingsStore).catalogQuickFiltersAvailable;

  /* ---------- url state ---------- */
  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  /** Applied filters: the URL is the source of truth. */
  readonly filters = computed<ShopFilters>(() => filtersFromParams(this.queryParams()));

  /* ---------- mobile sheet: filters are staged and applied on "Show N results" ---------- */
  readonly sheetOpen = signal(false);
  private readonly draft = signal<ShopFilters>(EMPTY_FILTERS);
  /** What the filter controls show: the staged draft in the sheet, the URL otherwise. */
  readonly panel = computed(() => (this.sheetOpen() ? this.draft() : this.filters()));
  readonly sheetTotal = signal<number | null>(null);
  readonly sheetCounting = signal(false);

  /* ---------- results ---------- */
  readonly items = signal<Product[]>([]);
  readonly total = signal(0);
  readonly lastPage = signal(1);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly failed = signal(false);
  private readonly loadedPage = signal(1);
  private request: Subscription | null = null;

  readonly hasMore = computed(() => this.loadedPage() < this.lastPage());
  readonly searchClickProofs = signal<ReadonlyMap<number, string>>(new Map());
  private readonly measurement = inject(ShoppingMeasurementStore, { optional: true });

  trackSearchClick(productId: number): void {
    const proof = this.searchClickProofs().get(productId);
    if (proof) {
      this.measurement?.trackSearchClick(proof, productId);
    }
  }

  readonly shownCount = computed(() => this.items().length);
  readonly progress = computed(() =>
    this.total() ? Math.min(100, (this.shownCount() / this.total()) * 100) : 0,
  );
  readonly skeletons = Array.from({ length: 9 }, (_, i) => i);
  /** Skeletons replace the grid while a filter change refetches page 1. */
  readonly refetching = computed(() => this.loading() && !this.loadingMore());

  /* ---------- facets & directories ---------- */
  readonly facets = signal<ProductFacets | null>(null);
  readonly categoryTree = signal<Category[]>([]);
  readonly loadingCategories = signal(true);
  private readonly extraCategories = signal<Category[]>([]);
  readonly brands = signal<Brand[]>([]);
  readonly vendorList = signal<Vendor[]>([]);
  readonly recentlyViewed = signal<RecommendedProduct[]>([]);

  readonly view = signal<'grid' | 'list'>('grid');
  readonly productSearch = signal('');

  private readonly categoryIndex = computed(() => indexTree(this.categoryTree()));

  readonly brandItems = computed<ChecklistItem[]>(() =>
    this.brands().map((b) => ({ id: b.id, name: b.name, count: b.products_count ?? null })),
  );
  readonly vendorItems = computed<ChecklistItem[]>(() => {
    const list = this.vendorList().length ? this.vendorList() : vendorsFromProducts(this.items());
    return list.map((v) => ({ id: v.id, name: v.name }));
  });
  readonly attributeItems = computed(() => this.facets()?.attributes ?? []);
  readonly ratingCounts = computed(() => new Map((this.facets()?.ratings ?? []).map((r) => [r.score, r.count])));
  readonly currency = computed(() => this.facets()?.currency ?? '');
  readonly limits = signal<PriceLimits | null>(null);

  readonly filterCount = computed(() => activeFilterCount(this.filters()));
  readonly panelCount = computed(() => activeFilterCount(this.panel()));

  /* ---------- names for chips, heading and breadcrumb ---------- */
  private readonly categoryName = (id: number) =>
    this.categoryIndex().byId.get(id)?.name ?? this.extraCategories().find((c) => c.id === id)?.name ?? null;
  private readonly brandName = (id: number) => this.brands().find((b) => b.id === id)?.name ?? null;
  private readonly vendorName = (id: number) =>
    this.vendorList().find((v) => v.id === id)?.name ??
    vendorsFromProducts(this.items()).find((v) => v.id === id)?.name ??
    null;

  readonly activeCategory = computed(() => {
    const ids = this.filters().categoryIds;
    const [only] = ids;
    if (ids.length !== 1 || only === undefined) return null;
    const name = this.categoryName(only);
    return name ? { id: only, name } : null;
  });
  readonly singleVendor = computed(() => {
    const f = this.filters();
    const [only] = f.vendorIds;
    return f.vendorIds.length === 1 && only !== undefined && !f.categoryIds.length ? this.vendorName(only) : null;
  });
  readonly singleBrand = computed(() => {
    const f = this.filters();
    const [only] = f.brandIds;
    return f.brandIds.length === 1 && only !== undefined && !f.categoryIds.length && !f.vendorIds.length
      ? this.brandName(only)
      : null;
  });

  readonly chips = computed<ActiveChip[]>(() =>
    buildChips(this.filters(), {
      category: this.categoryName,
      brand: this.brandName,
      vendor: this.vendorName,
      attribute: (id) => this.attributeItems().find((a) => a.id === id)?.label ?? null,
      currency: this.currency(),
    }),
  );

  /** Recently viewed entries rendered with the same product tile (compact). */
  readonly recentProducts = computed(() => this.recentlyViewed().map(recommendedToProduct));

  constructor() {
    // The URL can link directly to a page of results as well as to its filters.
    let lastKey = '';
    let lastViewer = '';
    effect(() => {
      const filters = this.filters();
      const viewer = JSON.stringify([this.isAuthenticated(), this.session.customer()?.id]);
      const key = JSON.stringify([filterKey(filters), filters.page, this.preferences.language(), this.preferences.currencyId(), viewer]);
      untracked(() => {
        this.productSearch.set(filters.search ?? '');
        if (key !== lastKey) {
          lastKey = key;
          if (lastViewer !== viewer) {
            this.items.set([]);
            this.total.set(0);
            this.lastPage.set(1);
            lastViewer = viewer;
          }
          this.loadPage(filters, filters.page, false);
        }
      });
    });

    // Facets ignore the price filter so the slider limits stay the catalogue's range.
    effect((cleanup) => {
      this.preferences.language();
      this.preferences.currencyId();
      this.isAuthenticated();
      const request = { ...filtersToRequest(this.filters()), minPrice: undefined, maxPrice: undefined, page: undefined, sort: undefined };
      const sub = this.catalog.facets(request).subscribe({
        next: (data) => {
          this.facets.set(data ?? null);
          const min = Number(data?.min_price);
          const max = Number(data?.max_price);
          this.limits.set(
            data?.min_price != null && data?.max_price != null && Number.isFinite(min) && Number.isFinite(max) && max > min
              ? { min: Math.floor(min), max: Math.ceil(max) }
              : null,
          );
        },
        error: () => {
          this.facets.set(null);
          this.limits.set(null);
        },
      });
      cleanup(() => sub.unsubscribe());
    });

    // Refresh localized filter options when the shopper changes language.
    effect((cleanup) => {
      this.preferences.language();
      this.loadingCategories.set(true);
      const subs = [
        this.catalog.categoryTreeAll().subscribe({
          next: (tree) => {
            this.categoryTree.set(tree);
            this.loadingCategories.set(false);
          },
          error: () => {
            this.categoryTree.set([]);
            this.loadingCategories.set(false);
          },
        }),
        this.catalog.allBrands().subscribe({
          next: (brands) => this.brands.set(brands),
          error: () => this.brands.set([]),
        }),
        this.catalog.allVendors().subscribe({
          next: (vendors) => this.vendorList.set(vendors),
          error: () => this.vendorList.set([]),
        }),
      ];
      cleanup(() => subs.forEach((s) => s.unsubscribe()));
    });

    // Category ids not in the tree (deep or stale links) still get a name.
    effect((cleanup) => {
      this.preferences.language();
      const missing = this.filters().categoryIds.filter((id) => !this.categoryIndex().byId.has(id));
      if (this.loadingCategories() || !missing.length) return;
      const subs = missing.map((id) =>
        this.catalog.category(id).subscribe({
          next: (category) => category && this.extraCategories.update((list) => [...list.filter((c) => c.id !== id), category]),
          error: () => undefined,
        }),
      );
      cleanup(() => subs.forEach((s) => s.unsubscribe()));
    });

    // Product search: debounced 300ms; Enter applies at once (`submitSearch`).
    toObservable(this.productSearch)
      .pipe(
        map((term) => term.trim()),
        debounceTime(300),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((term) => {
        if ((term || null) !== this.panel().search) this.set({ search: term || null });
      });

    // "Show N results" in the sheet counts the staged filters.
    toObservable(this.draft)
      .pipe(
        map((draft) => (this.sheetOpen() ? draft : null)),
        debounceTime(250),
        switchMap((draft) => {
          if (!draft) return of(null);
          if (filterKey(draft) === filterKey(this.filters())) return of(this.total());
          this.sheetCounting.set(true);
          return this.catalog.products({ ...filtersToRequest(draft, 1), per_page: 1 }).pipe(
            map((page) => page.pagination.total),
            catchError(() => of(null)),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((total) => {
        this.sheetCounting.set(false);
        this.sheetTotal.set(total);
      });

    // Lock page scroll behind the sheet.
    effect(() => {
      const body = this.document.body;
      if (!body) return;
      body.style.overflow = this.sheetOpen() ? 'hidden' : '';
    });
    this.destroyRef.onDestroy(() => {
      this.portalSheet(false);
      if (this.document.body) this.document.body.style.overflow = '';
    });

    this.catalog
      .recentlyViewed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => this.recentlyViewed.set(items.slice(0, 8)),
        error: () => undefined,
      });
  }

  /* ---------- filter actions ---------- */

  /** One entry point for every control: stages in the sheet, navigates otherwise. */
  set(patch: ShopFilterPatch): void {
    if (this.sheetOpen()) {
      this.draft.update((d) => ({ ...d, ...patch, page: 1 }) as ShopFilters);
      return;
    }
    this.navigate({ ...this.filters(), ...patch, page: 1 } as ShopFilters);
  }

  toggleId(key: ShopIdKey, id: number): void {
    this.set({ [key]: toggleId(this.panel()[key], id) } as ShopFilterPatch);
  }

  setCategories(ids: number[]): void {
    this.set({ categoryIds: ids });
  }

  setPrice(change: PriceChange): void {
    this.set(change);
  }

  setRating(score: number | null): void {
    this.set({ minRating: score });
  }

  toggleInStock(): void {
    this.set({ inStock: !this.panel().inStock });
  }

  setSort(sort: ShopSort): void {
    this.navigate({ ...this.filters(), sort, page: 1 });
  }

  submitSearch(term: string): void {
    this.productSearch.set(term);
    this.set({ search: term.trim() || null });
  }

  /** Chip removal always acts on the applied filters. */
  removeChip(chip: ActiveChip): void {
    this.navigate({ ...this.filters(), ...chip.remove, page: 1 } as ShopFilters);
  }

  clearAll(): void {
    this.productSearch.set('');
    this.navigate({ ...EMPTY_FILTERS, sort: this.filters().sort });
  }

  /* ---------- sheet ---------- */
  openSheet(): void {
    this.draft.set(this.filters());
    this.sheetTotal.set(this.total());
    this.portalSheet(true);
    this.sheetOpen.set(true);
    // The sheet is `visibility: hidden` until this render lands; focus once it is visible.
    afterNextRender(
      { read: () => requestAnimationFrame(() => this.sheetClose()?.nativeElement.focus({ preventScroll: true })) },
      { injector: this.injector },
    );
  }

  closeSheet(): void {
    if (!this.sheetOpen()) return;
    this.sheetOpen.set(false);
    this.portalSheet(false);
  }

  clearDraft(): void {
    this.draft.set({ ...EMPTY_FILTERS, sort: this.draft().sort });
  }

  applySheet(): void {
    const next = this.draft();
    this.closeSheet();
    this.navigate(next);
  }

  /**
   * The page's <main> is its own stacking context (z-index 1), so a fixed sheet
   * inside it would sit under the header and tab bar. While open, the scrim
   * and sheet move to <body>; they return to their place on close or destroy.
   */
  private portalSheet(open: boolean): void {
    const sheet = this.sheetEl()?.nativeElement;
    const scrim = this.scrimEl()?.nativeElement;
    const body = this.document.body;
    if (!sheet || !scrim || !body) return;
    if (open) {
      if (this.sheetAnchor) return;
      this.sheetAnchor = this.document.createComment('shop-filters');
      scrim.before(this.sheetAnchor);
      body.append(scrim, sheet);
      void sheet.offsetHeight; // start the slide-up from the closed position
    } else if (this.sheetAnchor) {
      this.sheetAnchor.after(scrim, sheet);
      this.sheetAnchor.remove();
      this.sheetAnchor = null;
    }
  }

  /* ---------- results ---------- */
  loadMore(): void {
    if (this.loading() || this.loadingMore() || !this.hasMore()) {
      return;
    }
    this.loadPage(this.filters(), this.loadedPage() + 1, true);
  }

  retry(): void {
    const filters = this.filters();
    this.loadPage(filters, filters.page, false);
  }

  private navigate(next: ShopFilters): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: filtersToParams(next),
      queryParamsHandling: 'merge',
    });
  }

  private loadPage(filters: ShopFilters, page: number, append: boolean): void {
    this.request?.unsubscribe();
    this.failed.set(false);
    if (append) {
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.loadingMore.set(false);
    }
    this.request = this.catalog
      .products(filtersToRequest(filters, page), this.measurement?.headers())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (!append) this.metadata.apply({ kind: 'shop', seo: result.seo });
          const proofs = append ? new Map(this.searchClickProofs()) : new Map<number, string>();
          if (result.searchClickProof) {
            for (const item of result.items) {
              proofs.set(item.id, result.searchClickProof);
            }
          }
          this.searchClickProofs.set(proofs);
          this.items.set(append ? [...this.items(), ...result.items] : result.items);
          this.total.set(result.pagination.total);
          this.lastPage.set(result.pagination.last_page);
          this.loadedPage.set(result.pagination.current_page || page);
          this.loading.set(false);
          this.loadingMore.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadingMore.set(false);
          this.failed.set(true);
        },
      });
  }
}
