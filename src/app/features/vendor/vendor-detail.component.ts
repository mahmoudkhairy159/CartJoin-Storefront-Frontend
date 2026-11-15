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
import {
  BadgeCheck,
  LucideAngularModule,
  MapPin,
  MessageCircle,
  RotateCcw,
  Warehouse,
} from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { gradientFor, photoUrl } from '@core/placeholders';
import { Product, Vendor, VendorAddress } from '@domain/models/catalog.model';
import { EmptyStateComponent, ProductCardComponent, SkeletonComponent } from '@shared/components';
import { NotFoundComponent } from '../not-found/not-found.component';
import { initialOf } from '../catalog-common/product-view';
import { SignInNudgeComponent } from '../catalog-common/sign-in-nudge.component';

const ADDRESS_ICONS: Record<string, string> = {
  returns: 'rotate-ccw',
  warehouse: 'warehouse',
  legal: 'map-pin',
  office: 'map-pin',
};

/**
 * `/vendor/:slug` — vendor hero, addresses and product grid. `vendors/slug/{slug}`
 * and `vendor-addresses` need a session; guests get the nudge (the slug cannot
 * be resolved to an id without the vendor endpoint).
 */
@Component({
  selector: 'app-vendor-detail',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCardComponent,
    SkeletonComponent,
    EmptyStateComponent,
    SignInNudgeComponent,
    NotFoundComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ MapPin, Warehouse, RotateCcw, BadgeCheck, MessageCircle })],
  templateUrl: './vendor-detail.component.html',
  styleUrl: './vendor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VendorDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private request: Subscription | null = null;

  readonly isAuthenticated = this.session.isAuthenticated;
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
  readonly gradient = computed(() => gradientFor(this.vendor()?.id ?? 0));
  readonly since = computed(() => {
    const raw = this.vendor()?.approved_since;
    return raw ? String(new Date(raw).getFullYear()) : null;
  });
  readonly initialOf = initialOf;

  constructor() {
    effect(() => {
      const slug = this.params().get('slug');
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
    this.notFound.set(false);

    if (!this.session.isAuthenticated()) {
      this.loading.set(false);
      return;
    }
    if (!slug) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    this.request = this.catalog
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
          this.loadSecondary(vendor);
        },
        error: () => {
          this.loading.set(false);
          this.notFound.set(true);
        },
      });
  }

  private loadSecondary(vendor: Vendor): void {
    this.productsLoading.set(true);
    forkJoin({
      addresses: this.catalog
        .vendorAddresses(vendor.id)
        .pipe(catchError(() => of([] as VendorAddress[]))),
      products: this.catalog
        .products({ vendorId: vendor.id, per_page: 24 })
        .pipe(catchError(() => of(null))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ addresses, products }) => {
        if (addresses.length) {
          this.addresses.set(addresses);
        }
        this.products.set(products?.items ?? []);
        this.productsTotal.set(products?.pagination.total ?? vendor.products_count ?? 0);
        this.productsLoading.set(false);
      });
  }
}
