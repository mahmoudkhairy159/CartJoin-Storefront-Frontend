import { Routes } from '@angular/router';

/** `/checkout` (accordion) and `/checkout/confirm/:invoiceId` (the "Shukran" page). */
export const checkoutRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./checkout.component').then((m) => m.CheckoutComponent),
    data: { title: 'checkout.title', storefrontTemplate: 'checkout' },
  },
  {
    path: 'confirm/:invoiceId',
    loadComponent: () => import('./confirm/checkout-confirm.component').then((m) => m.CheckoutConfirmComponent),
    data: { title: 'checkout.confirmPageTitle', storefrontTemplate: 'checkout' },
  },
];
