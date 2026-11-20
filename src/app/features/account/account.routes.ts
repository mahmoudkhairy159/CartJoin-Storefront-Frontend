import { Routes } from '@angular/router';

/**
 * `/account/*` — the shell renders the sticky `.acct-nav`; each page is a
 * lazy component under `pages/<name>/`. Titles are translation keys.
 */
export const accountRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./shell/account-shell.component').then((m) => m.AccountShellComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./pages/overview/overview.component').then((m) => m.OverviewComponent),
        data: { title: 'account.title', storefrontTemplate: 'account' },
      },
      {
        path: 'orders',
        loadComponent: () => import('./pages/orders/orders.component').then((m) => m.OrdersComponent),
        data: { title: 'account.orders', storefrontTemplate: 'orders' },
      },
      {
        path: 'invoices/:id',
        loadComponent: () =>
          import('./pages/invoice-detail/invoice-detail.component').then((m) => m.InvoiceDetailComponent),
        data: { title: 'account.invoice', storefrontTemplate: 'invoice' },
      },
      {
        path: 'returns',
        loadComponent: () => import('./pages/returns/returns.component').then((m) => m.ReturnsComponent),
        data: { title: 'account.returns', storefrontTemplate: 'returns' },
      },
      {
        path: 'returns/:id',
        loadComponent: () =>
          import('./pages/return-detail/return-detail.component').then((m) => m.ReturnDetailComponent),
        data: { title: 'account.returnDetail', storefrontTemplate: 'returns' },
      },
      {
        path: 'wishlist',
        loadComponent: () => import('./pages/wishlist/wishlist.component').then((m) => m.WishlistComponent),
        data: { title: 'account.wishlist', storefrontTemplate: 'wishlist' },
      },
      {
        path: 'reviews',
        loadComponent: () => import('./pages/reviews/reviews.component').then((m) => m.ReviewsComponent),
        data: { title: 'account.reviews', storefrontTemplate: 'reviews' },
      },
      {
        path: 'wallet',
        loadComponent: () => import('./pages/wallet/wallet.component').then((m) => m.WalletComponent),
        data: { title: 'account.wallet', storefrontTemplate: 'wallet' },
      },
      {
        path: 'loyalty',
        loadComponent: () => import('./pages/loyalty/loyalty.component').then((m) => m.LoyaltyComponent),
        data: { title: 'account.loyalty', storefrontTemplate: 'loyalty' },
      },
      {
        path: 'gift-cards',
        loadComponent: () => import('./pages/gift-cards/gift-cards.component').then((m) => m.GiftCardsComponent),
        data: { title: 'account.giftCards', storefrontTemplate: 'gift_cards' },
      },
      {
        path: 'gift-cards/buy',
        loadComponent: () => import('./pages/gift-cards/gift-card-buy.component').then((m) => m.GiftCardBuyComponent),
        data: { title: 'giftPurchase.buy', storefrontTemplate: 'gift_cards' },
      },
      {
        path: 'gift-cards/purchases/:publicId',
        loadComponent: () => import('./pages/gift-cards/gift-card-purchase.component').then((m) => m.GiftCardPurchaseComponent),
        data: { title: 'giftPurchase.purchase', storefrontTemplate: 'gift_cards' },
      },
      {
        path: 'payments',
        loadComponent: () => import('./pages/payments/payments.component').then((m) => m.PaymentsComponent),
        data: { title: 'account.payments', storefrontTemplate: 'payments' },
      },
      {
        path: 'profile',
        loadComponent: () => import('./pages/profile/profile.component').then((m) => m.ProfileComponent),
        data: { title: 'account.profile', storefrontTemplate: 'profile' },
      },
      {
        path: 'notifications',
        loadComponent: () =>
          import('./pages/notifications/notifications.component').then((m) => m.NotificationsComponent),
        data: { title: 'account.notifications', storefrontTemplate: 'notifications' },
      },
      {
        path: 'support',
        loadComponent: () => import('./pages/support/support.component').then((m) => m.SupportComponent),
        data: { title: 'account.support', storefrontTemplate: 'support' },
      },
    ],
  },
];
