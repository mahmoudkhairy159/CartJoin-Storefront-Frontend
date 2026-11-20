import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { photoUrl } from '@core/placeholders';
import { Vendor } from '@domain/models/catalog.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';

/**
 * `/vendor` — the vendor directory as a list of media cells. `GET vendors` is a
 * public browsing surface, so guests browse the same directory signed-in
 * customers do.
 */
@Component({
  selector: 'app-vendor-list',
  imports: [RouterLink, TranslatePipe, SkeletonComponent, EmptyStateComponent, IconComponent, PhotoComponent],
  templateUrl: './vendor-list.component.html',
  styleUrl: './vendor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VendorListComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly search$ = new Subject<string>();

  readonly vendors = signal<Vendor[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly search = signal('');

  constructor() {
    this.load('');
    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((term) => this.load(term));
  }

  onSearch(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.search.set(value);
    this.search$.next(value.trim());
  }

  logo(vendor: Vendor): string {
    return photoUrl(vendor.logo_url, 'vendors', vendor.id ?? 0);
  }

  since(vendor: Vendor): string | null {
    return vendor.approved_since ? String(new Date(vendor.approved_since).getFullYear()) : null;
  }

  private load(term: string): void {
    this.loading.set(true);
    this.catalog
      .vendors(term || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.vendors.set(page.items);
          this.total.set(page.pagination.total);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }
}
