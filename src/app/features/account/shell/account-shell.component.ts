import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
  Bell,
  CreditCard,
  Gift,
  Heart,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  LucideAngularModule,
  Package,
  RotateCcw,
  Sparkles,
  Star,
  UserRound,
  Wallet,
} from 'lucide-angular';

import { AuthService } from '@core/auth/auth.service';
import { SessionStore } from '@core/auth/session.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { provideLucideIcons } from '@shared/icons';
import { AccountStore } from '../account.store';

interface NavItem {
  path: string;
  key: string;
  icon: string;
  badge?: () => number;
}

/** `.acct` two-column shell: sticky nav (avatar, three groups, sign out) + outlet. */
@Component({
  selector: 'app-account-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslatePipe, LucideAngularModule],
  providers: [
    provideLucideIcons({
      LayoutDashboard,
      Package,
      RotateCcw,
      Heart,
      Star,
      Wallet,
      Sparkles,
      Gift,
      CreditCard,
      UserRound,
      Bell,
      LifeBuoy,
      LogOut,
    }),
  ],
  templateUrl: './account-shell.component.html',
  styleUrl: './account-shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly wishlist = inject(WishlistStore);

  readonly session = inject(SessionStore);
  readonly store = inject(AccountStore);

  readonly initial = computed(() => (this.session.customer()?.name ?? '?').trim().charAt(0).toUpperCase());
  readonly tierLine = computed(() => {
    const loyalty = this.store.loyalty();
    return loyalty ? { tier: loyalty.tier?.name ?? null, points: loyalty.available_points } : null;
  });

  readonly primary: NavItem[] = [
    { path: '', key: 'account.overview', icon: 'layout-dashboard' },
    { path: 'orders', key: 'account.orders', icon: 'package', badge: () => this.store.openOrders().length },
    { path: 'returns', key: 'account.returns', icon: 'rotate-ccw' },
    { path: 'wishlist', key: 'account.wishlist', icon: 'heart', badge: () => this.wishlist.count() },
    { path: 'reviews', key: 'account.reviews', icon: 'star' },
  ];
  readonly money: NavItem[] = [
    { path: 'wallet', key: 'account.wallet', icon: 'wallet' },
    { path: 'loyalty', key: 'account.loyalty', icon: 'sparkles' },
    { path: 'gift-cards', key: 'account.giftCards', icon: 'gift' },
    { path: 'payments', key: 'account.payments', icon: 'credit-card' },
  ];
  readonly settings: NavItem[] = [
    { path: 'profile', key: 'account.profile', icon: 'user-round' },
    { path: 'notifications', key: 'account.notifications', icon: 'bell', badge: () => this.store.unreadNotifications() },
    { path: 'support', key: 'account.support', icon: 'life-buoy' },
  ];

  constructor() {
    this.store.loadLoyalty();
    this.store.loadInvoices();
    this.store.loadUnread();
  }

  signOut(): void {
    this.auth
      .logout()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => void this.router.navigate(['/']));
  }
}
