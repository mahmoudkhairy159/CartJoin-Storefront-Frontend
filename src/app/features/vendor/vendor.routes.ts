import { Routes } from '@angular/router';

/** `/vendor` (maisons directory) and `/vendor/:slug` (storefront of one maison). */
export const vendorRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./vendor-list.component').then((m) => m.VendorListComponent),
    data: { title: 'vendor.title', storefrontTemplate: 'vendors' },
  },
  {
    path: ':slug',
    loadComponent: () => import('./vendor-detail.component').then((m) => m.VendorDetailComponent),
    data: { title: 'vendor.title', storefrontTemplate: 'vendor' },
  },
];
