import { PreferencesStore } from '@core/preferences/preferences.store';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, debounceTime, distinctUntilChanged, map } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { Pagination } from '@core/models/paginated.model';
import { Category, Product, RecommendedProduct, VendorSummary } from '@domain/models/catalog.model';
import { EmptyStateComponent, ProductCardComponent, SkeletonComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { recommendedToProduct } from '../commerce-common/product-adapters';
import { vendorsFromProducts } from '../catalog-common/product-view';
import {
  SHOP_PAGE_SIZE,
  SHOP_SORTS,
  ShopFilterPatch,
  ShopFilters,
  ShopSort,
  filterKey,
  filtersFromParams,
  filtersToParams,
  filtersToRequest,
} from './shop-filters';
import { IconComponent } from '@shared/icons';

interface ActiveChip {
  key: keyof ShopFilters;
  label: string;
  translate: boolean;
  /** Interpolation params when `translate` is true. */
  params?: Record<string, unknown>;
}

@Component({
  selector: 'app-shop',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCardComponent,
    SkeletonComponent,
    EmptyStateComponent,
    IconComponent,
    PageNavComponent,
  ],
  templateUrl: './shop.component.html',
  styleUrl: './shop.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShopComponent {
  private readonly preferences = inject(PreferencesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly sorts = SHOP_SORTS;
  readonly isAuthenticated = this.session.isAuthenticated;

  /* ---------- url state ---------- */
  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  readonly filters = computed<ShopFilters>(() => filtersFromParams(this.queryParams()));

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
  readonly shownCount = computed(() => this.items().length);
  readonly progress = computed(() =>
    this.total() ? Math.min(100, (this.shownCount() / this.total()) * 100) : 0,
  );
  readonly skeletons = Array.from({ length: 9 }, (_, i) => i);

  /* ---------- facets ---------- */
  readonly ratings = signal<{score: number; count: number}[]>([]);
  readonly attributes = signal<{id: number; label: string; count: number}[]>([]);
  readonly limits = signal<{min: string; max: string} | null>(null);
  readonly categories = signal<Category[]>([]);
  readonly categoryPagination = signal<Pagination | null>(null);
  readonly categoryPage = signal(1);
  readonly categoryTrail = signal<{ category: Category; page: number }[]>([]);
  readonly currentCategoryGroup = computed(() => this.categoryTrail().at(-1)?.category);
  readonly loadingCategories = signal(true);
  private readonly selectedCategory = signal<Category | null>(null);
  readonly apiVendors = signal<VendorSummary[]>([]);
  readonly vendorPage = signal(1);
  readonly vendorPagination = signal<Pagination | null>(null);
  readonly vendorSearch = signal('');
  private readonly vendorTerm = toSignal(toObservable(this.vendorSearch).pipe(
    map((term) => term.trim()), debounceTime(250), distinctUntilChanged(),
  ), { initialValue: '' });
  readonly vendors = computed<VendorSummary[]>(() => {
    const fromApi = this.apiVendors();
    return this.vendorPagination() ? fromApi : vendorsFromProducts(this.items());
  });
  readonly recentlyViewed = signal<RecommendedProduct[]>([]);

  readonly view = signal<'grid' | 'list'>('grid');
  readonly filtersOpen = signal(false);
  readonly priceMin = signal('');
  readonly priceMax = signal('');

  readonly activeCategory = computed(() => {
    const id = this.filters().categoryId;
    const selected = this.selectedCategory();
    return this.categories().find((category) => category.id === id)
      ?? (selected?.id === id ? selected : null);
  });

  private readonly selectedVendor = signal<VendorSummary | null>(null);
  readonly activeVendor = computed(() => {
    const id = this.filters().vendorId;
    const selected = this.selectedVendor();
    return this.vendors().find((vendor) => vendor.id === id)
      ?? (selected?.id === id ? selected : null)
      ?? vendorsFromProducts(this.items()).find((vendor) => vendor.id === id)
      ?? null;
  });

  readonly chips = computed<ActiveChip[]>(() => {
    const f = this.filters();
    const chips: ActiveChip[] = [];
    if (f.search) {
      chips.push({ key: 'search', label: `“${f.search}”`, translate: false });
    }
    if (f.categoryId) {
      chips.push({
        key: 'categoryId',
        label: this.activeCategory()?.name ?? 'shop.category',
        translate: !this.activeCategory(),
      });
    }
    if (f.vendorId) {
      chips.push({
        key: 'vendorId',
        label: this.activeVendor()?.name ?? 'shop.vendor',
        translate: !this.activeVendor(),
      });
    }
    if (f.brandId) {
      chips.push({ key: 'brandId', label: 'shop.brand', translate: true });
    }
    if (f.minPrice || f.maxPrice) {
      chips.push({
        key: 'minPrice',
        label: `${f.minPrice ?? '0'} – ${f.maxPrice ?? '∞'}`,
        translate: false,
      });
    }
    if (f.minRating) chips.push({ key: 'minRating', label: 'designCatalog.ratingUp', translate: true, params: { score: f.minRating } });
    if (f.attributeValueId) chips.push({key: 'attributeValueId', label: this.attributes().find(a => a.id === f.attributeValueId)?.label ?? 'discovery.attribute', translate: !this.attributes().some(a => a.id === f.attributeValueId)});
    if (f.inStock) {
      chips.push({ key: 'inStock', label: 'shop.inStockOnly', translate: true });
    }
    return chips;
  });

  /** Recently viewed entries rendered with the same product tile (compact). */
  readonly recentProducts = computed(() => this.recentlyViewed().map(recommendedToProduct));

  constructor() {
    // Any filter change (except page) restarts the list from page 1.
    let lastKey = '';
    let lastViewer = '';
    effect(() => {
      const filters = this.filters();
      const viewer = JSON.stringify([this.isAuthenticated(), this.session.customer()?.id]);
      const key = JSON.stringify([filterKey(filters), this.preferences.language(), this.preferences.currencyId(), viewer]);
      untracked(() => {
        if (key !== lastKey) {
          lastKey = key;
          if (lastViewer !== viewer) {
            this.items.set([]);
            this.total.set(0);
            this.lastPage.set(1);
            lastViewer = viewer;
          }
          this.priceMin.set(filters.minPrice ?? '');
          this.priceMax.set(filters.maxPrice ?? '');
          this.loadPage(filters, 1, false);
        }
      });
    });

    effect((cleanup) => {
      this.preferences.language();
      this.preferences.currencyId();
      this.isAuthenticated();
      const request = filtersToRequest(this.filters());
      const sub = this.catalog.facets(request).subscribe({
        next: (data) => {
          this.attributes.set(data?.attributes ?? []);
          this.ratings.set(data?.ratings ?? []);
          this.limits.set(data?.min_price != null && data?.max_price != null ? {min: String(data.min_price), max: String(data.max_price)} : null);
        },
        error: () => { this.attributes.set([]); this.ratings.set([]); this.limits.set(null); },
      });
      cleanup(() => sub.unsubscribe());
    });

    effect((cleanup) => {
      this.preferences.language();
      const parent = this.currentCategoryGroup()?.id;
      const page = this.categoryPage();
      this.loadingCategories.set(true);
      const request = this.catalog.categoriesTree(parent, page).subscribe({
        next: (result) => {
          this.categories.set(result.items);
          this.categoryPagination.set(result.pagination);
          this.loadingCategories.set(false);
        },
        error: () => {
          this.categories.set([]);
          this.categoryPagination.set(null);
          this.loadingCategories.set(false);
        },
      });
      cleanup(() => request.unsubscribe());
    });

    const categoryId = computed(() => this.filters().categoryId);
    effect((cleanup) => {
      this.preferences.language();
      const id = categoryId();
      this.selectedCategory.set(null);
      if (!id) return;
      const request = this.catalog.category(id).subscribe({
        next: (category) => this.selectedCategory.set(category ?? null),
        error: () => this.selectedCategory.set(null),
      });
      cleanup(() => request.unsubscribe());
    });

    let lastVendorTerm = '';
    effect((cleanup) => {
      this.preferences.language();
      const term = this.vendorTerm();
      const page = this.vendorPage();
      if (term !== lastVendorTerm) {
        lastVendorTerm = term;
        if (page !== 1) {
          this.vendorPage.set(1);
          return;
        }
      }
      const request = this.catalog.vendors(term || undefined, { page, per_page: 10 }).subscribe({
        next: (result) => {
          this.apiVendors.set(result.items);
          this.vendorPagination.set(result.pagination);
        },
        error: () => {
          this.apiVendors.set([]);
          this.vendorPagination.set(null);
        },
      });
      cleanup(() => request.unsubscribe());
    });

    this.catalog
      .recentlyViewed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => this.recentlyViewed.set(items.slice(0, 8)),
        error: () => undefined,
      });
  }

  /* ---------- actions ---------- */
  patch(patch: ShopFilterPatch): void {
    const next: ShopFilters = { ...this.filters(), ...patch, page: 1 } as ShopFilters;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: filtersToParams(next),
      replaceUrl: false,
    });
  }

  clear(key: keyof ShopFilters): void {
    switch (key) {
      case 'minPrice':
        this.patch({ minPrice: null, maxPrice: null });
        break;
      case 'inStock':
        this.patch({ inStock: false });
        break;
      case 'sort':
        this.patch({ sort: 'relevance' });
        break;
      case 'search':
        this.patch({ search: null });
        break;
      default:
        this.patch({ [key]: null } as ShopFilterPatch);
    }
  }

  clearAll(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  toggleCategory(category: Category): void {
    this.patch({ categoryId: this.filters().categoryId === category.id ? null : category.id });
  }

  toggleVendor(vendor: VendorSummary): void {
    this.selectedVendor.set(vendor);
    this.patch({ vendorId: this.filters().vendorId === vendor.id ? null : vendor.id });
  }

  browseChildren(category: Category): void {
    this.categoryTrail.update((trail) => [...trail, { category, page: this.categoryPage() }]);
    this.categoryPage.set(1);
  }

  browseParent(): void {
    const parent = this.categoryTrail().at(-1);
    if (parent) {
      this.categoryTrail.update((trail) => trail.slice(0, -1));
      this.categoryPage.set(parent.page);
    }
  }

  toggleInStock(): void {
    this.patch({ inStock: !this.filters().inStock });
  }

  setSort(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as ShopSort;
    this.patch({ sort: value });
  }

  applyPrice(): void {
    const min = this.priceMin().trim();
    const max = this.priceMax().trim();
    this.patch({ minPrice: min || null, maxPrice: max || null });
  }

  onPriceInput(which: 'min' | 'max', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    (which === 'min' ? this.priceMin : this.priceMax).set(value);
  }

  loadMore(): void {
    if (this.loading() || this.loadingMore() || !this.hasMore()) {
      return;
    }
    this.loadPage(this.filters(), this.loadedPage() + 1, true);
  }

  retry(): void {
    this.loadPage(this.filters(), 1, false);
  }

  isSelectedCategory(id: number): boolean {
    return this.filters().categoryId === id;
  }

  trackChip(_: number, chip: ActiveChip): string {
    return chip.key;
  }

  /* ---------- loading ---------- */
  private loadPage(filters: ShopFilters, page: number, append: boolean): void {
    this.request?.unsubscribe();
    this.failed.set(false);
    if (append) {
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.loadingMore.set(false);
    }
    const request = filtersToRequest(filters, page);
    const source =
      filters.search && !filters.categoryId && !filters.vendorId && !filters.brandId
        ? this.catalog.search(filters.search, request)
        : this.catalog.products(request);

    this.request = source.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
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

  readonly pageSize = SHOP_PAGE_SIZE;
}
