import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, forkJoin } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { ToastService } from '@core/notifications/toast.service';
import { FeatureAccessStore, STOCK_WATCH_SUBSCRIBE } from '@core/state/feature-access.store';
import { AppNotification, NotificationTopic } from '@domain/models/engagement.model';
import { EmptyStateComponent, SkeletonComponent } from '@shared/components';
import { AccountStore } from '../../account.store';

type Filter = 'all' | 'unread' | string;

/** Notification list with category tag + Open / Mark read / Dismiss, and topic toggles. */
@Component({
  selector: 'app-account-notifications',
  imports: [RouterLink, DatePipe, TranslatePipe, SkeletonComponent, EmptyStateComponent],
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsComponent {
  private readonly api = inject(EngagementApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly store = inject(AccountStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly featureAccess = inject(FeatureAccessStore);

  readonly stockWatchMessageKey = computed(() =>
    this.featureAccess.messageKey(STOCK_WATCH_SUBSCRIBE),
  );

  readonly items = signal<AppNotification[]>([]);
  readonly loading = signal(true);
  readonly dismissed = signal<Set<string>>(new Set());
  readonly filter = signal<Filter>('all');
  readonly topics = signal<NotificationTopic[]>([]);
  readonly topicsLoading = signal(true);
  readonly busyTopic = signal<string | null>(null);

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
    this.store.request(this.api.notifications({ per_page: 30 }))
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (page) => {
          this.items.set(page.items);
          this.store.setUnread(page.items.filter((item) => !item.read_at).length);
        },
        error: () => undefined,
      });

    forkJoin({ topics: this.api.topics(), subscribed: this.api.subscriptions() })
      .pipe(
        finalize(() => this.topicsLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ topics, subscribed }) => {
          const set = new Set(subscribed);
          this.topics.set(
            topics.map((topic) => ({
              ...topic,
              subscribed: set.size ? set.has(topic.key) : topic.subscribed,
            })),
          );
        },
        error: () => undefined,
      });
  }

  open(item: AppNotification): void {
    this.markRead(item, true);
    const url = item.action_url;
    if (!url) {
      return;
    }
    if (/^https?:\/\//.test(url)) {
      window.open(url, '_blank', 'noopener');
    } else {
      void this.router.navigateByUrl(url);
    }
  }

  markRead(item: AppNotification, silent = false): void {
    if (item.read_at) {
      return;
    }
    const readAt = new Date().toISOString();
    this.items.update((list) =>
      list.map((entry) => (entry.id === item.id ? { ...entry, read_at: readAt } : entry)),
    );
    this.store.setUnread(this.unreadCount());
    this.api
      .markRead(item.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (!silent) {
            this.toast.show('account.markedRead');
          }
        },
        error: () => undefined,
      });
  }

  dismiss(item: AppNotification): void {
    this.markRead(item, true);
    this.dismissed.update((set) => new Set([...set, item.id]));
  }

  markAll(): void {
    const now = new Date().toISOString();
    this.items.update((list) => list.map((entry) => ({ ...entry, read_at: entry.read_at ?? now })));
    this.store.setUnread(0);
    this.api
      .markAllRead()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.toast.show('account.allMarkedRead'), error: () => undefined });
  }

  toggleTopic(topic: NotificationTopic): void {
    if (this.busyTopic()) {
      return;
    }
    this.busyTopic.set(topic.key);
    const next = !topic.subscribed;
    const request = next ? this.api.subscribe(topic.key) : this.api.unsubscribe(topic.key);
    request
      .pipe(
        finalize(() => this.busyTopic.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () =>
          this.topics.update((list) =>
            list.map((entry) => (entry.key === topic.key ? { ...entry, subscribed: next } : entry)),
          ),
        error: () => undefined,
      });
  }
}
