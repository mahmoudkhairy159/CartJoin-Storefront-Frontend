# Noor Market — Storefront Frontend

Customer-facing storefront for the multitenant marketplace. Angular 22
(standalone, zoneless, signals), Bun, SCSS design tokens, ngx-translate
(en / ar, RTL), Lucide icons.

- Backend: `../Laravel-Multitenancy-Ecommerce-Single-DB` on the **`user-api`**
  guard → `/api/user/v1` (see `documentation/api-reference.md` there).
- Design source of truth: `../Laravel-Multitenancy-Ecommerce-Single-DB/design/storefront/index.html`
  — the "Noir" cinematic-luxury prototype (Ivory light variant, Vero-style
  mixed-case type, Lucide icons, effects layer). Every screen here mirrors it.
- Conventions: `CODING-STANDARDS.md` (binding).

## Run

```bash
bun install
bunx ng serve --port 4400          # dev: API at http://localhost:8000, tenant pinned by id
```

`src/environments/environment.development.ts` pins `tenantId` (sent as
`X-Tenant-ID`); production resolves the tenant from the host subdomain and
sends no header.

## Verify

```bash
bun run typecheck   # tsc --noEmit (necessary, not sufficient — templates only fail at build)
bunx ng build
bunx ng test
bun run i18n:check  # en/ar leaf parity across public/i18n + fragments
```

## Structure

```
src/app
  core/        api client, interceptors (tenant · bearer · locale · error), auth, guards,
               i18n, theme, preferences, toast, stores (cart, wishlist, storefront settings)
  domain/      backend resource types + integer enums
  shared/      effects directives (reveal, words, magnetic, tilt, count-up, parallax,
               sticky CTA, peek), UI primitives (photo, product card, section head, …)
  layout/      storefront shell (preloader, ticker, header, footer, tab bar, ⌘K palette,
               cursor, toast, cookie, drawer, lightbox), auth shell
  features/    home · shop · product · vendor · brands · flash · branches · faqs · journal ·
               cms · auth · cart · checkout · account/* · tracking · not-found
public/i18n    en.json / ar.json (+ fragments/ merged by `bun run i18n:merge`)
```

## Route → API map

| Route | Endpoints |
|---|---|
| `/` | storefront/home · storefront/settings · flash-sales/active · recommendations/trending |
| `/shop` | storefront/products · search/products · category/categories/tree · brands |
| `/product/:slug` | storefront/products/{slug} · price-quote · reviews · questions · related · frequently-bought-together · track-view |
| `/vendor`, `/vendor/:slug` | vendors · vendors/slug/{slug} · vendor-addresses · storefront/products?vendorId |
| `/brands` · `/flash` · `/branches` · `/faqs` | brands · flash-sales/active · tenant-branches · faq-categories + faqs |
| `/cart` | cart · cart/items · coupon · gift-cards · wallet · loyalty-redemption · shipping-estimate |
| `/checkout` | me/addresses · area/* · payment/methods · POST checkout (Idempotency-Key) |
| `/account/*` | me/* · invoices · orders/cancel · returns · refunds · payments · wallet · loyalty · gift-cards · notifications · support-tickets |
| `/track/:orderNo` | shipments/orders/{order} · shipments/{id}/track |
