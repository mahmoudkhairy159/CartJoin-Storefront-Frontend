import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { Pagination } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { photoUrl } from '@core/placeholders';
import { Vendor } from '@domain/models/catalog.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { IconComponent } from '@shared/icons';

/**
 * `/vendor` — the vendor directory as a list of media cells. `GET vendors` is a
 * public browsing surface, so guests browse the same directory signed-in
 * customers do.
 */
@Component({
  selector: 'app-vendor-list',
  imports: [RouterLink, TranslatePipe, SkeletonComponent, EmptyStateComponent, IconComponent, PhotoComponent, PageNavComponent],
  templateUrl: './vendor-list.component.html',
  styleUrl: './vendor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VendorListComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly preferences = inject(PreferencesStore);

  readonly vendors = signal<Vendor[]>([]);
  readonly pagination = signal<Pagination | null>(null);
  readonly total = computed(() => this.pagination()?.total ?? 0);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly search = signal('');
  private readonly term = toSignal(toObservable(this.search).pipe(
    map((value) => value.trim()), debounceTime(300), distinctUntilChanged(),
  ), { initialValue: '' });
  readonly page = signal(1);
  private readonly retryCount = signal(0);

  constructor() {
    let previousTerm = '';
    effect((cleanup) => {
      this.preferences.language();
      this.retryCount();
      const term = this.term();
      const page = this.page();
      if (term !== previousTerm) {
        previousTerm = term;
        if (page !== 1) {
          this.page.set(1);
          return;
        }
      }
      this.loading.set(true);
      this.failed.set(false);
      const request = this.catalog.vendors(term || undefined, { page }).subscribe({
        next: (result) => {
          this.vendors.set(result.items);
          this.pagination.set(result.pagination);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
      cleanup(() => request.unsubscribe());
    });
  }

  onSearch(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.search.set(value);
  }

  retry(): void {
    this.retryCount.update((count) => count + 1);
  }

  logo(vendor: Vendor): string {
    return photoUrl(vendor.logo_url, 'vendors', vendor.id ?? 0);
  }

  since(vendor: Vendor): string | null {
    return vendor.approved_since ? String(new Date(vendor.approved_since).getFullYear()) : null;
  }

}
