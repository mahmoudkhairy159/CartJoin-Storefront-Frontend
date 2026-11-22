import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { Pagination } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Branch } from '@domain/models/storefront.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent, StatusBadgeComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { IconComponent } from '@shared/icons';

/** `/branches` — tenant branches / pick-up points (`GET tenant-branches`, public). */
@Component({
  selector: 'app-branches',
  imports: [
    PhotoComponent,
    RouterLink,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    PageNavComponent,
    IconComponent,
  ],
  templateUrl: './branches.component.html',
  styleUrl: './branches.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchesComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly preferences = inject(PreferencesStore);

  readonly branches = signal<Branch[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly page = signal(1);
  readonly pagination = signal<Pagination | null>(null);
  private readonly retryCount = signal(0);

  constructor() {
    effect((onCleanup) => {
      this.preferences.language();
      this.retryCount();
      this.loading.set(true);
      this.failed.set(false);
      const request = this.catalog.branches(this.page()).subscribe({
        next: (result) => {
          this.branches.set(result.items);
          this.pagination.set(result.pagination);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  retry(): void {
    this.retryCount.update((count) => count + 1);
  }

  weekday(day: number): string {
    return new Intl.DateTimeFormat(this.preferences.language(), { weekday: 'long', timeZone: 'UTC' })
      .format(new Date(Date.UTC(2024, 0, day)));
  }

  /** Google Maps deep link from coordinates, else a text search on the address. */
  directions(branch: Branch): string {
    const { address, latitude, longitude } = branch.address ?? {};
    const query = latitude != null && longitude != null
      ? `${latitude},${longitude}`
      : [branch.name, address].filter(Boolean).join(' ');
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }
}
