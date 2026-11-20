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
import { finalize, forkJoin } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { ToastService } from '@core/notifications/toast.service';
import { FeatureAccessStore, STOCK_WATCH_SUBSCRIBE } from '@core/state/feature-access.store';
import { AppNotification, NotificationTopic } from '@domain/models/engagement.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { AccountStore } from '../../account.store';

type Filter = 'all' | 'unread' | string;

const DRAFT_REMINDER = 'order_draft_reminder';
const DRAFT_PATH = /^\/order-drafts\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Notification list with category tag + Open / Mark read / Dismiss, and topic toggles. */
@Component({
  selector: 'app-account-notifications',
  imports: [DatePipe, TranslatePipe, SkeletonComponent, EmptyStateComponent],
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

  readonly stockWatchMessageKey = computed(() =>
    this.featureAccess.messageKey(STOCK_WATCH_SUBSCRIBE),
  );

  readonly items = linkedSignal({ source: this.store.scope, computation: (): AppNotification[] => [] });
  readonly loading = linkedSignal({ source: this.store.scope, computation: (scope) => scope !== null });
  readonly dismissed = linkedSignal({ source: this.store.scope, computation: () => new Set<string>() });
  readonly filter = linkedSignal({ source: this.store.scope, computation: (): Filter => 'all' });
  readonly topics = linkedSignal({ source: this.store.scope, computation: (): NotificationTopic[] => [] });
  readonly topicsLoading = linkedSignal({ source: this.store.scope, computation: (scope) => scope !== null });
  readonly busyTopic = linkedSignal({ source: this.store.scope, computation: (): string | null => null });

  readonly categories = computed(() => {
    const set = new Set<string>();
    for (const item of this.items()) {
      if (item.category) {
        set.add(item.category);
      }
    }
    return [...set];
  });
  readonly unreadCount = computed(() => this.items().filter((item) => !item.read_at).length);
  readonly visible = computed(() => {
    const filter = this.filter();
    const gone = this.dismissed();
    return this.items()
      .filter((item) => !gone.has(item.id))
      .filter((item) =>
        filter === 'all' ? true : filter === 'unread' ? !item.read_at : item.category === filter,
      );
  });

  constructor() {
    effect((onCleanup) => {
      const scope = this.store.scope();
      if (scope === null) return;

      const notices = this.store.request(this.api.notifications({ per_page: 30 }))
        .pipe(finalize(() => {
          if (this.store.scope() === scope) this.loading.set(false);
        }))
        .subscribe({
          next: (page) => {
            if (this.store.scope() !== scope) return;
            this.items.set(page.items);
            this.loading.set(false);
            this.store.setUnread(page.items.filter((item) => !item.read_at).length);
          },
          error: () => undefined,
        });

      const topics = this.store.request(forkJoin({ topics: this.api.topics(), subscribed: this.api.subscriptions() }))
        .pipe(finalize(() => {
          if (this.store.scope() === scope) this.topicsLoading.set(false);
        }))
        .subscribe({
          next: ({ topics, subscribed }) => {
            if (this.store.scope() !== scope) return;
            const set = new Set(subscribed);
            this.topics.set(topics.map((topic) => ({
              ...topic,
              subscribed: set.size ? set.has(topic.key) : topic.subscribed,
            })));
          },
          error: () => undefined,
        });

      onCleanup(() => {
        notices.unsubscribe();
        topics.unsubscribe();
      });
    });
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
    if (item.data?.['type'] !== DRAFT_REMINDER || url === null) return url;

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
    if (scope === null) return;

    const url = this.actionUrl(item);
    this.markRead(item, true);
    if (!url || this.store.scope() !== scope) return;

    if (/^https?:\/\//.test(url)) {
      const features = item.data?.['type'] === DRAFT_REMINDER ? 'noopener,noreferrer' : 'noopener';
      this.document.defaultView?.open(url, '_blank', features);
    } else {
      void this.router.navigateByUrl(url);
    }
  }

  markRead(item: AppNotification, silent = false): void {
    const scope = this.itemScope(item);
    if (scope === null || item.read_at) return;

    const readAt = new Date().toISOString();
    this.items.update((list) =>
      list.map((entry) => (entry.id === item.id ? { ...entry, read_at: readAt } : entry)),
    );
    this.store.setUnread(this.unreadCount());
    this.store.request(this.api.markRead(item.id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (!silent && this.store.scope() === scope) {
            this.toast.show('account.markedRead');
          }
        },
        error: () => undefined,
      });
  }

  dismiss(item: AppNotification): void {
    const scope = this.itemScope(item);
    if (scope === null) return;

    this.markRead(item, true);
    if (this.store.scope() === scope) this.dismissed.update((set) => new Set([...set, item.id]));
  }

  markAll(): void {
    const scope = this.store.scope();
    if (scope === null || this.unreadCount() === 0) return;

    const now = new Date().toISOString();
    this.items.update((list) => list.map((entry) => ({ ...entry, read_at: entry.read_at ?? now })));
    this.store.setUnread(0);
    this.store.request(this.api.markAllRead())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (this.store.scope() === scope) this.toast.show('account.allMarkedRead');
        },
        error: () => undefined,
      });
  }

  toggleTopic(topic: NotificationTopic): void {
    const scope = this.store.scope();
    if (scope === null || this.busyTopic() || !this.topics().includes(topic)) {
      return;
    }
    this.busyTopic.set(topic.key);
    const next = !topic.subscribed;
    const request = next ? this.api.subscribe(topic.key) : this.api.unsubscribe(topic.key);
    this.store.request(request)
      .pipe(
        finalize(() => {
          if (this.store.scope() === scope) this.busyTopic.set(null);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          if (this.store.scope() !== scope) return;
          this.topics.update((list) =>
            list.map((entry) => (entry.key === topic.key ? { ...entry, subscribed: next } : entry)),
          );
        },
        error: () => undefined,
      });
  }

  private itemScope(item: AppNotification): string | null {
    return this.items().includes(item) ? this.store.scope() : null;
  }
}
