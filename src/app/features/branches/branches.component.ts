import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowUpRight, Clock, LucideAngularModule, Phone } from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';

import { CatalogApi } from '@core/api/catalog.api';
import { PLACEHOLDER, gradientFor } from '@core/placeholders';
import { Branch } from '@domain/models/storefront.model';
import { EmptyStateComponent, SkeletonComponent, StatusBadgeComponent } from '@shared/components';
import { RevealDirective } from '@shared/effects';
import { pad2 } from '../catalog-common/product-view';

/** `/branches` — tenant branches / pick-up points (`GET tenant-branches`, public). */
@Component({
  selector: 'app-branches',
  imports: [
    RouterLink,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    RevealDirective,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Clock, Phone, ArrowUpRight })],
  templateUrl: './branches.component.html',
  styleUrl: './branches.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchesComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly branches = signal<Branch[]>([]);
  readonly loading = signal(true);
  readonly pad2 = pad2;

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

  image(branch: Branch): string {
    return branch.image_url || PLACEHOLDER.branch;
  }

  gradient(branch: Branch, index: number): string {
    return gradientFor((branch.id ?? index) + 1);
  }

  /** Google Maps deep link from coordinates, else a text search on the address. */
  directions(branch: Branch): string {
    if (branch.latitude && branch.longitude) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${branch.latitude},${branch.longitude}`)}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([branch.name, branch.address].filter(Boolean).join(' '))}`;
  }
}
