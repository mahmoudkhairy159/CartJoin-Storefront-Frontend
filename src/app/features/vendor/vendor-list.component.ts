import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowUpRight, LucideAngularModule, Search } from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { gradientFor, photoUrl } from '@core/placeholders';
import { Vendor } from '@domain/models/catalog.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { PeekDirective, RevealDirective, RevealStaggerDirective } from '@shared/effects';
import { initialOf, pad2 } from '../catalog-common/product-view';
import { SignInNudgeComponent } from '../catalog-common/sign-in-nudge.component';

/**
 * `/vendor` — the maisons directory as an editorial list. `GET vendors` is
 * behind `auth:user-api`, so guests see a sign-in nudge instead.
 */
@Component({
  selector: 'app-vendor-list',
  imports: [
    RouterLink,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    SignInNudgeComponent,
    RevealDirective,
    RevealStaggerDirective,
    PeekDirective,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowUpRight, Search })],
  templateUrl: './vendor-list.component.html',
  styleUrl: './vendor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VendorListComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly search$ = new Subject<string>();

  readonly isAuthenticated = this.session.isAuthenticated;
  readonly vendors = signal<Vendor[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly search = signal('');

  readonly pad2 = pad2;
  readonly initialOf = initialOf;

  constructor() {
    if (this.session.isAuthenticated()) {
      this.load('');
      this.search$
        .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
        .subscribe((term) => this.load(term));
    }
  }

  onSearch(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.search.set(value);
    this.search$.next(value.trim());
  }

  logo(vendor: Vendor, index: number): string {
    return photoUrl(vendor.logo_url, 'vendors', vendor.id ?? index);
  }

  gradient(vendor: Vendor, index: number): string {
    return gradientFor(vendor.id ?? index);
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
