import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Branch } from '@domain/models/storefront.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent, StatusBadgeComponent } from '@shared/components';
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

  constructor() {
    effect((onCleanup) => {
      this.preferences.language();
      this.loading.set(true);
      const request = this.catalog.branches().subscribe({
        next: (list) => {
          this.branches.set(list);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
      onCleanup(() => request.unsubscribe());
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
