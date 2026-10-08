import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Check, Lock, LucideAngularModule } from 'lucide-angular';
import { finalize } from 'rxjs';

import { MoneyApi } from '@core/api/money.api';
import { LoyaltyExpiringBucket, LoyaltyTier, LoyaltyTransaction } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { CountUpDirective, RevealDirective } from '@shared/effects';
import { provideLucideIcons } from '@shared/icons';
import { AccountStore } from '../../account.store';

/** Ring that draws to the next tier, ladder, perks, expiring points, activity. */
@Component({
  selector: 'app-account-loyalty',
  imports: [
    RouterLink,
    DatePipe,
    TranslatePipe,
    SkeletonComponent,
    EmptyStateComponent,
    CountUpDirective,
    RevealDirective,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ Check, Lock })],
  templateUrl: './loyalty.component.html',
  styleUrl: './loyalty.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoyaltyComponent {
  private readonly api = inject(MoneyApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly store = inject(AccountStore);
  readonly account = this.store.loyalty;
  readonly activity = signal<LoyaltyTransaction[]>([]);
  readonly activityLoading = signal(true);
  readonly expiring = signal<LoyaltyExpiringBucket[]>([]);
  readonly drawn = signal(false);

  readonly nextTier = computed(() => this.account()?.next_tier ?? null);
  readonly progress = computed(() => {
    const account = this.account();
    const next = this.nextTier();
    if (!account || !next || next.threshold_points <= 0) {
      return account ? 100 : 0;
    }
    return Math.min(100, Math.round((account.qualifying_points / next.threshold_points) * 100));
  });
  readonly ringPercent = computed(() => (this.drawn() ? this.progress() : 0));
  readonly remaining = computed(() => {
    const account = this.account();
    const next = this.nextTier();
    return account && next ? Math.max(0, next.threshold_points - account.qualifying_points) : 0;
  });
  readonly ladder = computed<LoyaltyTier[]>(() => {
    const account = this.account();
    if (!account) {
      return [];
    }
    if (account.tiers?.length) {
      return [...account.tiers].sort((a, b) => a.threshold_points - b.threshold_points);
    }
    return [account.tier, account.next_tier].filter((tier): tier is LoyaltyTier => !!tier);
  });
  readonly perks = computed(() => {
    const account = this.account();
    const current = account?.tier;
    const ladder = this.ladder();
    const currentIndex = ladder.findIndex((tier) => tier.id === current?.id);
    return ladder.flatMap((tier, index) =>
      (tier.perks ?? []).map((perk) => ({ perk, tier: tier.name, locked: index > currentIndex })),
    );
  });
  readonly soonest = computed(() =>
    [...this.expiring()].sort((a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime())[0] ?? null,
  );

  constructor() {
    this.store.loadLoyalty(true);
    setTimeout(() => this.drawn.set(true), 120);

    this.api
      .loyaltyTransactions({ per_page: 20 })
      .pipe(
        finalize(() => this.activityLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (page) => this.activity.set(page.items), error: () => undefined });

    this.api
      .expiringPoints()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (buckets) => this.expiring.set(buckets.length ? buckets : (this.account()?.expiring ?? [])),
        error: () => this.expiring.set(this.account()?.expiring ?? []),
      });
  }

  isCurrent(tier: LoyaltyTier): boolean {
    return tier.id === this.account()?.tier?.id;
  }
}
