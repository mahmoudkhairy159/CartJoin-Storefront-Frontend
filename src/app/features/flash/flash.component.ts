import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, DatePipe, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, catchError, finalize, forkJoin, of, timeout } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { StorefrontMetadataService } from '@core/seo/storefront-metadata.service';
import { SessionStore } from '@core/auth/session.store';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { FlashSale } from '@domain/models/catalog.model';
import { Paginated } from '@core/models/paginated.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { FlashOfferComponent } from './flash-offer.component';

@Component({
  selector: 'app-flash',
  imports: [AppImageComponent, DatePipe, RouterLink, TranslatePipe, EmptyStateComponent, FlashOfferComponent, SkeletonComponent],
  templateUrl: './flash.component.html',
  styleUrl: './flash.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlashComponent {
  private readonly metadata = inject(StorefrontMetadataService);
  private readonly catalog = inject(CatalogApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly preferences = inject(PreferencesStore);
  private readonly session = inject(SessionStore);
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly refresh = signal(0);
  private readonly now = signal(Date.now());
  private readonly clockOffset = signal(0);

  readonly slug = computed(() => this.params().get('slug'));
  readonly sale = signal<FlashSale | null>(null);
  readonly active = signal<Paginated<FlashSale> | null>(null);
  readonly upcoming = signal<Paginated<FlashSale> | null>(null);
  readonly page = signal(1);
  readonly upcomingPage = signal(1);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly authenticated = this.session.isAuthenticated;
  readonly reminder = signal<{ id: number; subscribed: boolean } | null>(null);
  readonly reminderBusy = signal(false);
  readonly reminderFailed = signal(false);
  /** Tenant campaign media only; no stock-photo fallback. */
  readonly heroImage = computed(() => this.sale()?.image_url || null);
  readonly scheduled = computed(() => this.sale()?.phase === 'scheduled');
  readonly ended = computed(() => {
    const sale = this.sale();
    return !!sale && new Date(sale.ends_at).getTime() <= this.now() + this.clockOffset();
  });
  private readonly remaining = computed(() => {
    const sale = this.sale();
    if (!sale) return 0;
    const target = this.scheduled() ? sale.starts_at : sale.ends_at;
    return Math.max(0, Math.ceil((new Date(target).getTime() - this.now() - this.clockOffset()) / 1000));
  });
  readonly countdown = computed(() => {
    const seconds = this.remaining();
    const pad = (value: number) => String(value).padStart(2, '0');

    return { h: pad(Math.floor(seconds / 3600)), m: pad(Math.floor(seconds / 60) % 60), s: pad(seconds % 60) };
  });

  constructor() {
    effect(() => {
      const sale = this.sale();
      if (this.slug() && sale && !this.loading()) {
        this.metadata.applyDirectory(sale, sale.phase === 'ended' || sale.phase === 'cancelled');
      }
    });
    effect((cleanup) => {
      const slug = this.slug();
      const page = this.page();
      const upcomingPage = this.upcomingPage();
      this.refresh();
      this.preferences.language();
      this.preferences.currencyId();
      if (this.settings.flashSalesAvailable() === false) {
        this.sale.set(null);
        this.active.set(null);
        this.upcoming.set(null);
        this.loading.set(false);
        this.failed.set(false);
        return;
      }
      this.loading.set(true);
      const request: Observable<FlashSale | { active: Paginated<FlashSale>; upcoming: Paginated<FlashSale> } | undefined> = slug
        ? this.catalog.flashCampaign(slug, page)
        : forkJoin({
            active: this.catalog.flashSales('active', page),
            upcoming: this.catalog.flashSales('upcoming', upcomingPage),
          });
      const subscription = request.pipe(timeout({ first: 10_000 }), finalize(() => this.loading.set(false))).subscribe({
        next: (result) => {
          this.failed.set(false);
          if (result && 'active' in result) {
            this.active.set(result.active);
            this.upcoming.set(result.upcoming);
          } else {
            this.sale.set(result ?? null);
          }
          const campaign = result && 'active' in result ? result.active.items[0] : result;
          const time = Date.parse(campaign?.server_time ?? '');
          this.clockOffset.set(Number.isFinite(time) ? time - Date.now() : 0);
        },
        error: (error: unknown) => {
          this.failed.set(!(slug && error instanceof HttpErrorResponse && error.status === 404));
          this.sale.set(null);
          this.active.set(null);
          this.upcoming.set(null);
        },
      });
      cleanup(() => subscription.unsubscribe());
    });

    effect((cleanup) => {
      const campaign = this.sale();
      const isSignedIn = this.authenticated();
      if (!isSignedIn || !campaign || campaign.phase !== 'scheduled') {
        this.reminder.set(null);
        return;
      }
      const subscription = this.catalog.flashReminder(campaign.id)
        .pipe(catchError(() => of(undefined)))
        .subscribe((data) => {
          if (data) this.reminder.set({ id: campaign.id, subscribed: data.subscribed });
        });
      cleanup(() => subscription.unsubscribe());
    });

    if (!this.browser) return;
    const view = this.document.defaultView;
    const focus = (): void => this.reload();
    view?.addEventListener('focus', focus);
    let ticks = 0;
    const timer = setInterval(() => {
      this.now.set(Date.now());
      if (this.document.visibilityState !== 'visible') return;
      const scheduleKey = this.sale()?.phase;
      if ((++ticks % 30 === 0) || (scheduleKey === 'scheduled' && this.remaining() === 0 && ticks % 5 === 0)) {
        this.reload();
      }
    }, 1000);
    this.destroyRef.onDestroy(() => {
      clearInterval(timer);
      view?.removeEventListener('focus', focus);
    });
  }

  reload(): void {
    this.refresh.update((revision) => revision + 1);
  }

  campaignLive(campaign: FlashSale): boolean {
    const now = this.now() + this.clockOffset();
    return !this.failed() && (!campaign.phase || campaign.phase === 'active')
      && Date.parse(campaign.starts_at) <= now
      && now < Date.parse(campaign.ends_at);
  }

  toggleReminder(campaign: FlashSale): void {
    if (this.reminderBusy() || this.reminder()?.id !== campaign.id) return;
    this.reminderBusy.set(true);
    this.reminderFailed.set(false);
    this.catalog.flashReminder(campaign.id, !this.reminder()?.subscribed).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.reminderBusy.set(false)),
    ).subscribe({
      next: (data) => {
        if (data && campaign.id === this.sale()?.id) {
          this.reminder.set({ id: campaign.id, subscribed: data.subscribed });
        }
      },
      error: () => this.reminderFailed.set(true),
    });
  }

  get returnUrl(): string {
    return this.router.url;
  }
}
