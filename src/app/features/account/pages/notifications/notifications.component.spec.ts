import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { MoneyApi } from '@core/api/money.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { Paginated } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { FeatureAccessStore } from '@core/state/feature-access.store';
import { TenantService } from '@core/tenant/tenant.service';
import { AppNotification, NotificationUnreadCount } from '@domain/models/engagement.model';
import { AccountStore } from '../../account.store';
import { NotificationsComponent } from './notifications.component';

const draftUrl = 'https://shop.example.test/order-drafts/12d12aca-3eed-4c79-8b85-cd916da63b4d?lang=ar';

describe('Storefront account inbox', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['store', 'buyer'] as const)('clears private notices and ignores late reads after a %s switch', (changed) => {
    const first = new Subject<Paginated<AppNotification>>();
    const second = new Subject<Paginated<AppNotification>>();
    const read = new Subject<AppNotification>();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { fixture, component, notifications, markRead, markAllRead, dismissNotification, scopeChanged, toast, account } = render(first, second, read);
    const previous = notice('shared-id', 'Old private draft');
    const previousUnread = notice('old-unread', 'Read before scope changes');
    first.next(page([previous, previousUnread]));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(previous.title);

    component.dismiss(previous);
    component.markRead(previousUnread);
    expect(dismissNotification.mock.calls).toEqual([['shared-id']]);
    expect(markRead.mock.calls).toEqual([['old-unread']]);
    expect(component.items()).toContain(previous);
    component.filter.set('unread');

    scopeChanged[changed].update((value) => value + 1);
    expect(component.items()).toEqual([]);
    expect(component.filter()).toBe('all');
    component.open(previous);
    component.markRead(previousUnread);
    component.dismiss(previous);
    component.markAll();
    expect(open).not.toHaveBeenCalled();
    expect(markRead).toHaveBeenCalledTimes(1);
    expect(markAllRead).not.toHaveBeenCalled();

    first.next(page([notice('late-id', 'Late old private draft')]));
    read.next(previousUnread);
    fixture.detectChanges();
    expect(notifications).toHaveBeenCalledTimes(2);
    expect(toast.show).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).not.toContain('private draft');

    const current = notice('shared-id', 'New account notice');
    second.next(page([current]));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(current.title);
    expect(account.unreadNotifications()).toBe(1);
    component.open(previous);
    expect(open).not.toHaveBeenCalled();
    expect(markRead).toHaveBeenCalledTimes(1);
  });

  it('opens the trusted draft action with its selected locale and no referrer', () => {
    const notices = new Subject<Paginated<AppNotification>>();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { fixture, component, markRead } = render(notices);
    const item = notice('1', 'A private reminder');
    const invalid = notice('2', 'Malformed path', 'https://shop.example.test/order-drafts/wrong?lang=ar');
    const generic = { ...notice('3', 'Data without a trusted action'), action_url: undefined, data: { url: draftUrl } };
    notices.next(page([item, invalid, generic]));
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.notif button'));
    const openButtons = buttons.filter((button) => button.textContent?.trim() === 'account.open');
    expect(openButtons).toHaveLength(1);
    openButtons[0]?.click();
    expect(open).toHaveBeenCalledExactlyOnceWith(draftUrl, '_blank', 'noopener,noreferrer');
    expect(markRead).toHaveBeenCalledExactlyOnceWith('1');
    expect(component.actionUrl(generic)).toBeNull();
    expect(component.actionUrl(notice('4', 'Credential in URL', draftUrl.replace('//shop', '//buyer@shop')))).toBeNull();
    expect(component.actionUrl(notice('5', 'Unexpected query', `${draftUrl}&source=account`))).toBeNull();
  });
});

function render(
  first: Subject<Paginated<AppNotification>>,
  second = new Subject<Paginated<AppNotification>>(),
  read = new Subject<AppNotification>(),
) {
  const store = signal(1);
  const buyer = signal(1);
  const notifications = vi.fn().mockReturnValueOnce(first).mockReturnValue(second);
  const markRead = vi.fn((_id: string) => read);
  const markAllRead = vi.fn(() => of(undefined));
  const dismissNotification = vi.fn((_id: string) => of({ unread_count: 1 }));
  const toast = { show: vi.fn() };
  TestBed.configureTestingModule({
    imports: [NotificationsComponent],
    providers: [
      provideRouter([]),
      provideTranslateService(),
      { provide: OrdersApi, useValue: {} },
      { provide: MoneyApi, useValue: {} },
      { provide: SessionStore, useValue: { isAuthenticated: () => true, generation: buyer } },
      { provide: TenantService, useValue: { tenantId: store } },
      { provide: FeatureAccessStore, useValue: { messageKey: () => null } },
      { provide: ToastService, useValue: toast },
      { provide: EngagementApi, useValue: { notifications, markRead, markAllRead, dismissNotification, topics: () => of([]), subscriptions: () => of([]) } },
    ],
  });
  const fixture = TestBed.createComponent(NotificationsComponent);
  fixture.detectChanges();

  return {
    fixture,
    component: fixture.componentInstance,
    account: TestBed.inject(AccountStore),
    notifications,
    markRead,
    markAllRead,
    dismissNotification,
    scopeChanged: { store, buyer },
    toast,
  };
}

function notice(id: string, title: string, url = draftUrl): AppNotification {
  return { id, title, action_url: url, data: { type: 'order_draft_reminder' }, created_at: '2026-11-20T00:00:00Z' };
}

function page(items: AppNotification[]): Paginated<AppNotification> & NotificationUnreadCount {
  return { items, unread_count: items.filter((item) => !item.read_at).length, pagination: { current_page: 1, last_page: 1, per_page: 30, from: 1, to: items.length, total: items.length } };
}
