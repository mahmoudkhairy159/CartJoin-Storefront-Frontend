import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { CatalogApi } from '@core/api/catalog.api';
import { PLACEHOLDER, gradientFor } from '@core/placeholders';
import { FlashSale, FlashSaleItem } from '@domain/models/catalog.model';
import { EmptyStateComponent, ProductCardComponent, SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';

type FlashChip = 'all' | 'under' | 'almost';

interface FlashRow {
  item: FlashSaleItem;
  claimed: number;
  remaining: number;
}

/** `/flash` — the active flash sale: hero with live countdown, then a grid with claimed bars per variant. */
@Component({
  selector: 'app-flash',
  imports: [
    RouterLink,
    TranslatePipe,
    MoneyPipe,
    ProductCardComponent,
    SkeletonComponent,
    EmptyStateComponent,
  ],
  templateUrl: './flash.component.html',
  styleUrl: './flash.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlashComponent {
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly sale = signal<FlashSale | null>(null);
  readonly loading = signal(true);
  readonly chip = signal<FlashChip>('all');
  readonly countdown = signal({ h: '00', m: '00', s: '00' });
  readonly rolling = signal({ h: false, m: false, s: false });
  readonly heroImage = computed(() => this.sale()?.image_url || PLACEHOLDER.flash);
  readonly heroGradient = computed(() => gradientFor(this.sale()?.id ?? 0));
  readonly ended = computed(() => {
    const sale = this.sale();
    return !!sale && new Date(sale.ends_at).getTime() <= Date.now();
  });

  readonly rows = computed<FlashRow[]>(() => {
    const sale = this.sale();
    if (!sale) {
      return [];
    }
    const rows = sale.products.map((item) => {
      const limit = item.stock_limit || 0;
      const remaining = Math.max(0, item.remaining_stock ?? 0);
      const claimed =
        limit > 0 ? Math.min(100, Math.max(0, Math.round(((limit - remaining) / limit) * 100))) : 0;
      return { item, claimed, remaining };
    });
    switch (this.chip()) {
      case 'under':
        return rows.filter((r) => Number(r.item.sale_price) < 500);
      case 'almost':
        return rows.filter((r) => r.claimed >= 75 || r.remaining <= 5);
      default:
        return rows;
    }
  });

  readonly chips: readonly { key: FlashChip; labelKey: string }[] = [
    { key: 'all', labelKey: 'flash.all' },
    { key: 'under', labelKey: 'flash.under500' },
    { key: 'almost', labelKey: 'flash.almostGone' },
  ];

  constructor() {
    this.catalog
      .flashSale()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (sale) => {
          this.sale.set(sale);
          this.loading.set(false);
          this.tick();
        },
        error: () => this.loading.set(false),
      });
    const timer = setInterval(() => this.tick(), 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  private tick(): void {
    const sale = this.sale();
    if (!sale) {
      return;
    }
    const remaining = Math.max(
      0,
      Math.floor((new Date(sale.ends_at).getTime() - Date.now()) / 1000),
    );
    const next = {
      h: String(Math.floor(remaining / 3600)).padStart(2, '0'),
      m: String(Math.floor((remaining % 3600) / 60)).padStart(2, '0'),
      s: String(remaining % 60).padStart(2, '0'),
    };
    const current = this.countdown();
    const changed = { h: current.h !== next.h, m: current.m !== next.m, s: current.s !== next.s };
    if (changed.h || changed.m || changed.s) {
      this.countdown.set(next);
      this.rolling.set({ h: false, m: false, s: false });
      requestAnimationFrame(() => this.rolling.set(changed));
    }
  }
}
