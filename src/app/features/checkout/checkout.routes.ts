import { Routes } from '@angular/router';

/**
 * `/checkout` (accordion), `/checkout/confirm/:invoiceId` (the "Shukran"
 * page) and `/checkout/payment-return` (the gateway redirect landing point,
 * open to guests so the polling endpoint variant is chosen by session).
 */
export const checkoutRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./checkout.component').then((m) => m.CheckoutComponent),
    data: { title: 'checkout.title', storefrontTemplate: 'checkout' },
  },
  {
    path: 'confirm/:invoiceId',
    loadComponent: () =>
      import('./confirm/checkout-confirm.component').then((m) => m.CheckoutConfirmComponent),
    data: { title: 'checkout.confirmPageTitle', storefrontTemplate: 'checkout' },
  },
  {
    path: 'payment-return',
    loadComponent: () =>
      import('./payment-return/payment-return.component').then((m) => m.PaymentReturnComponent),
    data: { title: 'checkout.paymentReturn.title', storefrontTemplate: 'checkout' },
  },
];
