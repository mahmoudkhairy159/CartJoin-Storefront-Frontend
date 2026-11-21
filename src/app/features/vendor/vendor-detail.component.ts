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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { photoUrl } from '@core/placeholders';
import { Product, Vendor, VendorAddress } from '@domain/models/catalog.model';
import { EmptyStateComponent, PhotoComponent, ProductCardComponent, SkeletonComponent } from '@shared/components';
import { NotFoundComponent } from '../not-found/not-found.component';
import { IconComponent } from '@shared/icons';

const ADDRESS_ICONS: Record<string, string> = {
  returns: 'rotate-ccw',
  warehouse: 'warehouse',
  legal: 'map-pin',
  office: 'map-pin',
};

/**
 * `/vendor/:slug` — vendor hero, addresses and product grid. `vendors/slug/{slug}`
 * and `vendor-addresses` are public browsing surfaces, so guests browse the
 * same maker page signed-in customers do.
 */
@Component({
  selector: 'app-vendor-detail',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCardComponent,
    SkeletonComponent,
    EmptyStateComponent,
    NotFoundComponent,
    IconComponent,
    PhotoComponent,
  ],
  templateUrl: './vendor-detail.component.html',
  styleUrl: './vendor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VendorDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(CatalogApi);
  private readonly preferences = inject(PreferencesStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private request: Subscription | null = null;

  readonly vendor = signal<Vendor | null>(null);
  readonly addresses = signal<VendorAddress[]>([]);
  readonly products = signal<Product[]>([]);
  readonly productsTotal = signal(0);
  readonly loading = signal(true);
  readonly productsLoading = signal(false);
  readonly notFound = signal(false);

  readonly logo = computed(() =>
    photoUrl(this.vendor()?.logo_url, 'vendors', this.vendor()?.id ?? 0),
  );
  readonly since = computed(() => {
    const raw = this.vendor()?.approved_since;
    return raw ? String(new Date(raw).getFullYear()) : null;
  });

  constructor() {
    effect(() => {
      const slug = this.params().get('slug');
      this.preferences.language();
      this.preferences.currencyId();
      untracked(() => this.load(slug));
    });
  }

  addressIcon(address: VendorAddress): string {
    return ADDRESS_ICONS[address.type] ?? 'map-pin';
  }

  addressLine(address: VendorAddress): string {
    return [
      address.address_line_1,
      address.address_line_2,
      address.city,
      address.state,
      address.country,
    ]
      .filter((part): part is string => !!part)
      .join(', ');
  }

  private load(slug: string | null): void {
    this.request?.unsubscribe();
    this.vendor.set(null);
    this.addresses.set([]);
    this.products.set([]);
    this.productsLoading.set(false);
    this.productsTotal.set(0);
    this.notFound.set(false);

    if (!slug) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    const request = (this.request = new Subscription());
    request.add(this.catalog
      .vendorBySlug(slug)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (vendor) => {
          this.loading.set(false);
          if (!vendor) {
            this.notFound.set(true);
            return;
          }
          this.vendor.set(vendor);
          this.addresses.set(vendor.addresses ?? []);
          this.loadSecondary(vendor, request);
        },
        error: () => {
          this.loading.set(false);
          this.notFound.set(true);
        },
      }));
  }

  private loadSecondary(vendor: Vendor, request: Subscription): void {
    this.productsLoading.set(true);
    this.productsTotal.set(vendor.products_count ?? 0);

    // The vendor detail normally includes its addresses. Older responses can omit them.
    if (vendor.addresses == null) {
      request.add(this.catalog.vendorAddresses(vendor.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (addresses) => this.addresses.set(addresses),
        error: () => undefined,
      }));
    }

    request.add(this.catalog.products({ vendorId: vendor.id, per_page: 24 })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (products) => {
          this.products.set(products.items);
          this.productsTotal.set(products.pagination.total);
          this.productsLoading.set(false);
        },
        error: () => this.productsLoading.set(false),
      }));
  }
}
