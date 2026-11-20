import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { Branch } from '@domain/models/storefront.model';
import { EmptyStateComponent, SkeletonComponent, StatusBadgeComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';

/** `/branches` — tenant branches / pick-up points (`GET tenant-branches`, public). */
@Component({
  selector: 'app-branches',
  imports: [
    AppImageComponent,
    RouterLink,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    IconComponent,
  ],
  templateUrl: './branches.component.html',
  styleUrl: './branches.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchesComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly branches = signal<Branch[]>([]);
  readonly loading = signal(true);

  constructor() {
    this.catalog
      .branches()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.branches.set(list);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  /** Google Maps deep link from coordinates, else a text search on the address. */
  directions(branch: Branch): string {
    if (branch.latitude && branch.longitude) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${branch.latitude},${branch.longitude}`)}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([branch.name, branch.address].filter(Boolean).join(' '))}`;
  }
}
