<div align="center">

# CartJoin — Storefront

**The customer-facing marketplace, served per-tenant from one Angular 22 app.**

[![Angular](https://img.shields.io/badge/Angular-22-0F0F11?style=flat-square&logo=angular&logoColor=white)](https://angular.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Zoneless](https://img.shields.io/badge/change%20detection-zoneless-1F6FEB?style=flat-square)](src/app)
[● Live](https://img.shields.io/badge/%E2%97%8F%20live-cart--join.mahmoud--khairy.com-2EA043?style=flat-square)](https://cart-join.mahmoud-khairy.com)

*Frontend #1 of 4 in the [CartJoin](https://github.com/mahmoudkhairy159/Laravel-Multitenancy-Ecommerce-Single-DB) platform — one codebase, every tenant's storefront.*

</div>

---

## What this is

Every tenant gets their own storefront domain, backed by the same Angular build. The tenant is resolved from the domain (matched against `tenants.code` server-side), so `tenant-a.com` and `tenant-b.com` render isolated catalogs, currencies and branding from one deployment — no per-tenant builds.

## The shopping journey

| Surface | What the customer gets |
|---|---|
| **Home** | CMS-driven content blocks, hero banners, flash-sale rails |
| **Shop** | Faceted catalog — category tree, brands, price, vendor filters; server-side paging |
| **Product** | Variant picker, gallery, related & bought-together rails, live stock |
| **Cart & checkout** | Wallet balance and loyalty-point redemption, coupons, shipping rates, idempotency-keyed apply calls |
| **Account** | Orders, wishlist, addresses, profile |

Guests can browse everything public; cart/checkout/wishlist activate on sign-in — mirroring the backend's guard model.

## Engineering notes

- **Zoneless change detection** on Angular 22 signals — no ` zone.js`, no `NgZone`
- **Typed API layer** — every endpoint behind a feature API service; response envelopes normalized once
- **Tenant identity** — interceptor pins `X-Tenant-ID` where configured, otherwise the domain decides
- **Server-side paging everywhere** — the design system was ported from a dashboard template, but paging stays server-side like the API demands
- **Wallet/loyalty contract** — preview → `policy_checksum` → apply, with `Idempotency-Key` headers to make double-taps safe

## Try it — demo accounts

The live storefront and every locally seeded environment share the same demo users. One password for everything: **`Cartjoin@12345`**.

| Role | Login (field `identity`) |
|---|---|
| Customer | `demo.user@cartjoin.test` |

Sign in from the storefront's sign-in page (or `POST /api/user/v1/auth/login`). Guests can browse catalog, product pages and prices without an account — cart, checkout, wishlist and wallet/loyalty redemption activate on login.

More demo identities (admin / tenant / vendor) in the [core README](https://github.com/mahmoudkhairy159/Laravel-Multitenancy-Ecommerce-Single-DB#try-it--seeded-demo-accounts).

## Running locally

```bash
npm install --legacy-peer-deps
npx ng serve        # dev proxy points at the API
```

The tenant for a local run is pinned in `src/environments/environment.ts` (`tenantId`) — set it to any seeded tenant id.

## The platform

This app is one of four Angular clients on the [CartJoin core API](https://github.com/mahmoudkhairy159/Laravel-Multitenancy-Ecommerce-Single-DB):

[Platform core (Laravel 12)](https://github.com/mahmoudkhairy159/Laravel-Multitenancy-Ecommerce-Single-DB) · [Admin dashboard](https://github.com/mahmoudkhairy159/Angular-Multitenancy-Ecommerce-Admin-Dashboard-Frontend) · [Tenant back office](https://github.com/mahmoudkhairy159/Angular-Multitenancy-Ecommerce-Tenant-Dashboard-Frontend) · [Vendor portal](https://github.com/mahmoudkhairy159/Angular-Multitenancy-Ecommerce-Vendor-Dashboard-Frontend)

---

<div align="center">

Built and maintained by [Mahmoud Khairy](https://github.com/mahmoudkhairy159)

</div>
