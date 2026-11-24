import { DatePipe, DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, finalize, forkJoin } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { Pagination } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { FeatureAccessStore, STOCK_WATCH_SUBSCRIBE } from '@core/state/feature-access.store';
import {
  AppNotification,
  NOTIFICATION_CATEGORIES,
  NotificationCategory,
  NotificationTopic,
  NotificationUnreadCount,
} from '@domain/models/engagement.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { AccountStore } from '../../account.store';

type Filter = 'all' | 'unread' | NotificationCategory;

const DRAFT_REMINDER = 'order_draft_reminder';
const DRAFT_PATH = /^\/order-drafts\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const PAGE_SIZE = 30;

@Component({
  selector: 'app-account-notifications',
  imports: [DatePipe, TranslatePipe, SkeletonComponent, EmptyStateComponent, PageNavComponent],
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsComponent {
  private readonly api = inject(EngagementApi);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly store = inject(AccountStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly featureAccess = inject(FeatureAccessStore);
  private readonly preferences = inject(PreferencesStore);

  readonly stockWatchMessageKey = computed(() =>
    this.featureAccess.messageKey(STOCK_WATCH_SUBSCRIBE),
  );

  readonly categories = NOTIFICATION_CATEGORIES;
  readonly items = linkedSignal({ source: this.store.scope, computation: (): AppNotification[] => [] });
  readonly pagination = linkedSignal({ source: this.store.scope, computation: (): Pagination | null => null });
  readonly page = linkedSignal({ source: this.store.scope, computation: () => 1 });
  readonly filter = linkedSignal({ source: this.store.scope, computation: (): Filter => 'all' });
  readonly loading = linkedSignal({ source: this.store.scope, computation: (scope) => scope !== null });
  readonly listError = linkedSignal({ source: this.store.scope, computation: () => false });
  readonly listRevision = linkedSignal({ source: this.store.scope, computation: () => 0 });
  readonly busy = linkedSignal({ source: this.store.scope, computation: () => false });
  readonly unreadCount = this.store.unreadNotifications;

  readonly topics = linkedSignal({ source: this.store.scope, computation: (): NotificationTopic[] => [] });
  readonly topicsLoading = linkedSignal({ source: this.store.scope, computation: (scope) => scope !== null });
  readonly topicsError = linkedSignal({ source: this.store.scope, computation: () => false });
  readonly topicsRevision = linkedSignal({ source: this.store.scope, computation: () => 0 });
  readonly busyTopic = linkedSignal({ source: this.store.scope, computation: (): string | null => null });

  constructor() {
    effect((onCleanup) => {
      const scope = this.store.scope();
      if (scope === null) return;

      const filter = this.filter();
      const page = this.page();
      this.preferences.language();
      this.listRevision();
      this.loading.set(true);
      this.listError.set(false);

      const request = this.store.request(this.api.notifications({
        page,
        per_page: PAGE_SIZE,
        read: filter === 'unread' ? false : undefined,
        category: filter === 'all' || filter === 'unread' ? undefined : filter,
      })).subscribe({
        next: (result) => {
          if (result.pagination.last_page > 0 && page > result.pagination.last_page) {
            this.page.set(result.pagination.last_page);
            return;
          }
          this.items.set(result.items);
          this.pagination.set(result.pagination);
          if (typeof result.unread_count === 'number') this.store.setUnread(result.unread_count);
          this.loading.set(false);
        },
        error: () => {
          this.listError.set(true);
          this.loading.set(false);
        },
      });
      onCleanup(() => request.unsubscribe());
    });

    effect((onCleanup) => {
      const scope = this.store.scope();
      if (scope === null) return;

      this.preferences.language();
      this.topicsRevision();
      this.topicsLoading.set(true);
      this.topicsError.set(false);
      const request = this.store.request(forkJoin({
        topics: this.api.topics(),
        subscribed: this.api.subscriptions(),
      })).subscribe({
        next: ({ topics, subscribed }) => {
          const keys = new Set(subscribed);
          this.topics.set(topics.map((topic) => ({ ...topic, subscribed: keys.has(topic.key) })));
          this.topicsLoading.set(false);
        },
        error: () => {
          this.topicsError.set(true);
          this.topicsLoading.set(false);
        },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  retryList(): void {
    this.listRevision.update((value) => value + 1);
  }

  retryTopics(): void {
    this.topicsRevision.update((value) => value + 1);
  }

  selectFilter(filter: Filter): void {
    this.page.set(1);
    this.filter.set(filter);
  }

  actionUrl(item: AppNotification): string | null {
    const shipmentId = item.data?.['shipment_id'];
    if (typeof shipmentId === 'number' && Number.isSafeInteger(shipmentId) && shipmentId > 0) {
      const orderNumber = item.data?.['order_number'];
      return typeof orderNumber === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(orderNumber)
        ? this.router.serializeUrl(this.router.createUrlTree(['/track', orderNumber]))
        : null;
    }

    const url = item.action_url ?? null;
    if (!url) return null;
    if (item.data?.['type'] !== DRAFT_REMINDER) {
      return /^\/(?!\/)[^\s\\]*$/.test(url) ? url : null;
    }

    try {
      const target = new URL(url);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
      const secure = target.protocol === 'https:' || (loopback && target.protocol === 'http:');
      return secure && !target.username && !target.password && !target.hash && DRAFT_PATH.test(target.pathname)
        && (target.search === '?lang=en' || target.search === '?lang=ar') ? target.href : null;
    } catch {
      return null;
    }
  }

  open(item: AppNotification): void {
    const scope = this.itemScope(item);
    const url = this.actionUrl(item);
    if (scope === null || !url || this.busy() || this.loading()) return;

    if (/^https?:\/\//.test(url)) {
      this.document.defaultView?.open(url, '_blank', 'noopener,noreferrer');
      this.markRead(item, true);
      return;
    }

    const navigate = () => {
      if (this.store.scope() === scope) void this.router.navigateByUrl(url);
    };
    if (item.read_at) navigate();
    else this.markRead(item, true, navigate);
  }

  markRead(item: AppNotification, silent = false, completed?: () => void): void {
    if (this.itemScope(item) === null || item.read_at) return;

    this.mutate(this.api.markRead(item.id), silent ? undefined : 'account.markedRead', completed);
  }

  dismiss(item: AppNotification): void {
    if (this.itemScope(item) === null) return;

    this.mutate(this.api.dismissNotification(item.id));
  }

  markAll(): void {
    if (this.unreadCount() === 0) return;

    this.mutate(this.api.markAllRead(), 'account.allMarkedRead');
  }

  toggleTopic(topic: NotificationTopic): void {
    const scope = this.store.scope();
    if (scope === null || this.busyTopic() || !this.topics().includes(topic)) return;

    this.busyTopic.set(topic.key);
    const request = topic.subscribed ? this.api.unsubscribe(topic.key) : this.api.subscribe(topic.key);
    this.store.request(request)
      .pipe(
        finalize(() => {
          if (this.store.scope() === scope) this.busyTopic.set(null);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => this.retryTopics(),
        error: () => this.toast.show('errors.generic', { tone: 'danger' }),
      });
  }

  private mutate(
    request: Observable<Partial<NotificationUnreadCount> | undefined>,
    successMessage?: string,
    completed?: () => void,
  ): void {
    const scope = this.store.scope();
    if (scope === null || this.busy() || this.loading()) return;

    this.busy.set(true);
    this.store.request(request)
      .pipe(
        finalize(() => {
          if (this.store.scope() === scope) this.busy.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          if (typeof result?.unread_count === 'number') this.store.setUnread(result.unread_count);
          this.retryList();
          if (successMessage) this.toast.show(successMessage, { tone: 'success' });
          completed?.();
        },
        error: () => {
          this.toast.show('errors.generic', { tone: 'danger' });
          completed?.();
        },
      });
  }

  private itemScope(item: AppNotification): string | null {
    return this.items().includes(item) ? this.store.scope() : null;
  }
}
