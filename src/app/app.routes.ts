import { inject } from '@angular/core';
import { SessionStore } from '@core/auth/session.store';
import { Routes } from '@angular/router';

import { authGuard } from '@core/guards/auth.guard';
import { guestGuard } from '@core/guards/guest.guard';
import { followStorefrontRedirect } from '@core/seo/storefront-redirect.service';

/**
 * Route map — one entry per screen of the design prototype
 * (`design/storefront/index.html` → `#/design` "Angular route map").
 *
 * Public: home, shop, product, vendors, brands, flash, branches, faqs, cms
 * pages, journal. Guests can browse; cart/wishlist/checkout/account need a
 * session (`authGuard`), mirroring the backend where browsing surfaces
 * (catalog, brands, vendors, faqs) are public for guests and only
 * cart/wishlist/checkout/account sit behind `auth:user-api`.
 */
export const routes: Routes = [
  {
    path: 'preview/cms/:token',
    loadComponent: () =>
      import('@features/cms/cms-page.component').then((m) => m.CmsPageComponent),
    title: 'cms.preview',
  },
  {
    path: 'auth',
    canMatch: [guestGuard],
    loadChildren: () => import('@features/auth/auth.routes').then((m) => m.authRoutes),
  },
  {
    path: '',
    loadComponent: () =>
      import('@layout/storefront-layout/storefront-layout.component').then(
        (m) => m.StorefrontLayoutComponent,
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('@features/home/home.component').then((m) => m.HomeComponent),
        data: { title: 'home.title' },
      },
      {
        path: 'shop',
        loadComponent: () => import('@features/shop/shop.component').then((m) => m.ShopComponent),
        data: { title: 'shop.title', storefrontTemplate: 'shop' },
      },
      {
        path: 'product/:slug',
        loadComponent: () =>
          import('@features/product/product.component').then((m) => m.ProductComponent),
        data: { title: 'product.title', storefrontTemplate: 'product' },
      },
      {
        path: 'vendor',
        loadChildren: () => import('@features/vendor/vendor.routes').then((m) => m.vendorRoutes),
      },
      {
        path: 'brands',
        loadComponent: () =>
          import('@features/brands/brands.component').then((m) => m.BrandsComponent),
        data: { title: 'brands.title', storefrontTemplate: 'brands' },
      },
      {
        path: 'flash/:slug',
        loadComponent: () =>
          import('@features/flash/flash.component').then((m) => m.FlashComponent),
        data: { title: 'flash.title', storefrontTemplate: 'flash' },
      },
      {
        path: 'flash',
        loadComponent: () =>
          import('@features/flash/flash.component').then((m) => m.FlashComponent),
        data: { title: 'flash.title', storefrontTemplate: 'flash' },
      },
      {
        path: 'branches',
        loadComponent: () =>
          import('@features/branches/branches.component').then((m) => m.BranchesComponent),
        data: { title: 'branches.title', storefrontTemplate: 'branches' },
      },
      {
        path: 'faqs/:id',
        loadComponent: () => import('@features/faqs/faqs.component').then((m) => m.FaqsComponent),
        data: { title: 'faqs.title', storefrontTemplate: 'faqs' },
      },
      {
        path: 'faqs',
        loadComponent: () => import('@features/faqs/faqs.component').then((m) => m.FaqsComponent),
        data: { title: 'faqs.title', storefrontTemplate: 'faqs' },
      },
      {
        path: 'journal',
        loadComponent: () =>
          import('@features/journal/journal.component').then((m) => m.JournalComponent),
        data: { title: 'journal.title', storefrontTemplate: 'journal' },
      },
      {
        path: 'pages/:slug',
        canActivate: [followStorefrontRedirect],
        loadComponent: () =>
          import('@features/not-found/not-found.component').then((m) => m.NotFoundComponent),
        pathMatch: 'full',
        data: { title: 'notFound.title', storefrontTemplate: 'not_found' },
      },
      {
        path: 'preview/cms-editor',
        loadComponent: () =>
          import('@features/cms/cms-page.component').then((m) => m.CmsPageComponent),
        data: { cmsEditor: true, storefrontTemplate: 'page' },
      },
      {
        path: 'page/:slug',
        loadComponent: () =>
          import('@features/cms/cms-page.component').then((m) => m.CmsPageComponent),
        data: { title: 'cms.title', storefrontTemplate: 'page' },
      },
      {
        path: 'cart',
        loadComponent: () => import('@features/cart/cart.component').then((m) => m.CartComponent),
        data: { title: 'cart.title', storefrontTemplate: 'cart' },
      },
      {
        path: 'checkout',
        loadChildren: () =>
          import('@features/checkout/checkout.routes').then((m) => m.checkoutRoutes),
      },
      {
        path: 'order-drafts/:id',
        canMatch: [authGuard],
        loadComponent: () =>
          import('@features/checkout/draft/order-draft.component').then((m) => m.OrderDraftComponent),
        data: { title: 'orderDraft.title' },
      },
      {
        path: 'account',
        canMatch: [authGuard],
        loadChildren: () => import('@features/account/account.routes').then((m) => m.accountRoutes),
      },
      {
        path: 'track',
        loadComponent: () => import('@features/tracking/guest-tracking.component').then(m => m.GuestTrackingComponent),
        data: { title: 'guestTracking.title', storefrontTemplate: 'tracking' },
      },
      {
        path: 'track/:orderNo',
        canMatch: [() => !inject(SessionStore).isAuthenticated()],
        loadComponent: () => import('@features/tracking/guest-tracking.component').then(m => m.GuestTrackingComponent),
        data: { title: 'guestTracking.title', storefrontTemplate: 'tracking' },
      },
      {
        path: 'track/:orderNo',
        canMatch: [authGuard],
        loadComponent: () =>
          import('@features/tracking/tracking.component').then((m) => m.TrackingComponent),
        data: { title: 'tracking.title', storefrontTemplate: 'tracking' },
      },
      {
        path: 'maintenance',
        loadComponent: () =>
          import('@features/not-found/maintenance.component').then((m) => m.MaintenanceComponent),
        data: { title: 'maintenance.title', storefrontTemplate: 'maintenance' },
      },
      {
        path: '**',
        canActivate: [followStorefrontRedirect],
        loadComponent: () =>
          import('@features/not-found/not-found.component').then((m) => m.NotFoundComponent),
        data: { title: 'notFound.title', storefrontTemplate: 'not_found' },
      },
    ],
  },
];
