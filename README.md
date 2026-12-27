<div align="center">

<img src="public/cartjoin-mark.svg" width="64" height="64" alt="" />

# CartJoin — Storefront

**Customers shop across vendors and check out once. The Angular storefront adapts its catalog, branding and currency to each store.**

[![Angular](https://img.shields.io/badge/Angular-22-0F0F11?style=flat-square&logo=angular&logoColor=white)](https://angular.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Zoneless](https://img.shields.io/badge/change%20detection-zoneless-1F6FEB?style=flat-square)](src/app)
[![Live](https://img.shields.io/badge/%E2%97%8F%20live-cartjoin.com-2EA043?style=flat-square)](https://cartjoin.com)
[![CI](https://github.com/mahmoudkhairy159/CartJoin-Storefront-Frontend/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/mahmoudkhairy159/CartJoin-Storefront-Frontend/actions/workflows/ci.yml)

[Merchant platform](https://platform.cartjoin.com/) · [Laravel API](https://github.com/mahmoudkhairy159/CartJoin-Backend) · [Product guides](https://github.com/mahmoudkhairy159/CartJoin-Client-Docs)

</div>

The [checkout store](src/app/features/checkout/checkout.store.ts) binds an order to the server’s quote revision and reuses the same idempotency key on retry. [Recovery tests](src/app/features/checkout/checkout.store.spec.ts) cover refreshes, stale quotes and payment failures after invoice creation. See how the [Laravel transaction](https://github.com/mahmoudkhairy159/CartJoin-Backend/blob/master/Modules/Invoice/App/Services/CheckoutService.php) creates vendor orders and a single invoice, and how the [rollback test](https://github.com/mahmoudkhairy159/CartJoin-Backend/blob/master/Modules/Invoice/Tests/Feature/CheckoutAtomicityTest.php) handles a failed stock reservation.

![CartJoin checkout with pickup address, shipping steps and an invoice grouped by vendor](https://raw.githubusercontent.com/mahmoudkhairy159/CartJoin-Platform-Frontend/fa359d47885c6f9ac085aa5cff8fad8e390212f2/public/guided-screens/customer-screen-checkout-960w.webp)


## Try it live — demo accounts

Every surface is deployed and bilingual (English / Arabic). Log in with these demo accounts:

| Surface | Link | Login (identity) | Password |
| --- | --- | --- | --- |
| Storefront — shop as a customer | [cartjoin.com](https://cartjoin.com) | `demo.user@cartjoin.test` | `Cartjoin@12345` |
| Admin dashboard | [admin.cartjoin.com](https://admin.cartjoin.com) | `demo.admin@cartjoin.test` | `Cartjoin@12345` |
| Tenant dashboard | [tenant.cartjoin.com](https://tenant.cartjoin.com) | `demo.tenant@cartjoin.test` | `Cartjoin@12345` |
| Vendor dashboard | [vendor.cartjoin.com](https://vendor.cartjoin.com) | `demo.vendor@cartjoin.test` | `Cartjoin@12345` |
| API | [app.cartjoin.com](https://app.cartjoin.com) | — | — |
| Merchant onboarding | [platform.cartjoin.com/en](https://platform.cartjoin.com/en) | — | — |
| Client guides | [docs.cartjoin.com/docs/en](https://docs.cartjoin.com/docs/en) | — | — |

The storefront login accepts the demo email or any registered mobile. Data resets with each deployment — create your own test orders freely.


## The shopping journey

| Surface | What the customer gets |
|---|---|
| **Home** | Scheduled hero and promotional banners, CMS-driven content blocks, flash-sale rails |
| **Shop** | Faceted catalog — category tree, brands, price, vendor filters; server-side paging |
| **Flash Sale** | Campaign pricing and stock, with quick add for live offers and wishlist actions for the promoted variant |
| **Product** | Variant picker, gallery, related & bought-together rails, live stock, scheduled product-side banners |
| **Cart & checkout** | Wallet balance and loyalty-point redemption, coupons, shipping rates, idempotency-keyed apply calls |
| **Account** | Orders, wishlist, addresses, profile |
| **Help centre** | Search FAQs in English or Arabic, filter by category, and open an answer on its own page |

On a product page, **Retry** requests the same item again after a temporary connection or service failure. Missing and restricted products share a generic unavailable page. If access changes while the page is open, the next product refresh clears the item and its name from the browser tab.

Stock alerts follow the selected variant. Signed-in customers can cancel an existing alert even after restock or when the store has paused new alerts. If the store cannot confirm the alert, **Retry** checks its current status without repeating a subscription or cancellation.

Profile and the footer share a browser-local display currency through `PreferencesStore`. **Store default** in either picker clears the override. Profile reads every active page of `GET currencies`. If a page fails or returns incomplete data, the currency field stays disabled and a name change preserves the saved currency. The footer keeps the last available choices and offers **Retry** for the failed page. `ReferenceApi` validates each page before caching it. Cart, wallet preview and invoice amounts keep their transaction currency. The `me/update-preferences` endpoint accepts dark mode only. If currency pages repeat an ID or disagree about their size or total, the profile keeps the saved choice. Retrying reloads the affected store’s currency pages.

Signed-in customers can enter an unclaimed gift card in Cart or apply an owned card from Account → Gift cards. Checkout shows the priced remainder and asks for review when a tender change increases it. Where a store enables digital gift card offers, shoppers can buy a card with online payment, choose a recipient and schedule delivery, and follow the purchase in their account.

Opening `/cart` directly uses the cart request that also populates the header. If that request fails, the page retries once. Returning to the cart from another page refreshes the basket. Wallet and loyalty previews wait for the current cart currency and totals.

Cart item changes reload the server cart so header counts and totals stay in sync. Adding a product shows a pending state, a brief confirmation, and a cart bounce that respects reduced-motion preferences.

While a quantity change is pending, the cart keeps the last confirmed count and locks only that line’s controls. Signed-in shoppers can choose **Save for later** to move a variant to their wishlist. The cart waits for the server to confirm the saved variant before removing the line. If saving fails, the item stays in the cart. If removal is uncertain, the store reloads the cart and asks the shopper to check it. When available, **Undo** adds the original quantity back without removing the saved variant.

Guests can browse the catalog and keep a basket. When the store enables guest checkout, submitting an order requires a valid guest basket token. Signed-in customers can also access account features such as saved orders and wishlists.

If another tab signs out or switches buyers, this tab closes the active account page, private order draft or signed-in tracking view and asks for sign-in. Renewing the same session keeps the page open. A delayed profile or guest basket merge cannot restore the previous buyer after sign-out.

### Shipping and saved addresses

The basket shows progress toward free shipping only when its response carries a valid positive `free_shipping_threshold`. The delivery quote at checkout determines the actual charge. A cart without a threshold carries no promise about delivery time or price.

A quote requires a complete country, state and city. Checkout retains the entered recipient when saving an address. For older address records it resolves missing area details before requesting delivery options. An unavailable area invalidates the previous quote. The customer stays on the address step until the location is valid.

### Return eligibility

The account page selects only eligible units. A reason that blocks the whole order takes precedence. For deliveries made on different days, the localized date and time show the latest deadline on the order. Individual quantities can expire sooner. A failed lookup offers a retry. The receipt shows the refund method, with wallet details only when a wallet credit exists.

### Recovering a checkout

Open **Find a checkout** from an empty basket or visit `/checkout`. The page reads recent purchases with the current store and buyer credentials. It never sends an order on page load. Choose **View order** for the receipt, **Check payment** for the latest status, or **Try the payment again** when the server permits it. A payment under review must be reconciled before another attempt. **Resume checkout** reopens the current basket for review. For an expired session, select **Review a fresh quote**. **Buy again** refills an empty basket for a new purchase at current prices. Review the amount, accept the terms and place the new order explicitly.

For guests, the original shopping token lasts up to seven days. If it expires, is replaced or gets revoked, use `/track` with the vendor order number and original phone. A one-time verification code grants access to that order’s tracking summary only. Contact the store if verification is unavailable. Account claims still require a valid guest token and a separate code.

Deployment requires the Laravel checkout-session migrations and routes first. Both customer and `guest/` paths use the same operations under `/api/user/v1`. Guest requests carry the original `X-Guest-Token`, while account requests use the authenticated session.

| Request | Behavior |
| --- | --- |
| `GET checkout/recover`, `GET checkout/{id}` | Read authorized candidates or one selected checkout. |
| `POST checkout/start` | Bind the reviewed `purchase_cycle` and `basket_version`. An explicit restart also sends `restart: true` and requires repricing. |
| `POST checkout` | Confirm the returned checkout ID, reviewed basket version and cycle, quote and tender revisions, payment, wallet hold, amount and delivery details. |
| `POST checkout/{id}/buy-again` | Refill from a confirmed purchase against the current empty basket’s cycle and version. |

Start and confirmation reuse an attempt UUID in the `Idempotency-Key` header, scoped separately by operation on the server. Network failures and HTTP 409 `checkout_pending` trigger recovery and preserve the exact request in memory for an explicit retry. A definitive rejection invalidates consent and refreshes the quote. Errors containing `errors.invoice_id` open the committed invoice. A replay refreshes only the consumed basket. For up to 30 minutes, a tab’s session storage holds an opaque key, timestamp, cycle, version and optional checkout ID. They can mark an interrupted checkout in the authorized list. Reloading requires a fresh review of any unfinished purchase because addresses and payment details stay in memory. A new tab, browser restart or blocked storage can still use server recovery with valid credentials.

Payment retry eligibility comes from `can_retry`, including when a payment has yet to be created. An uncertain guest retry requires a new status check. A `review` result means the provider outcome needs investigation. Check again later or contact the store before attempting another payment.

On `/checkout/payment-return?invoice={id}`, the store checks `GET invoices/{id}/payment-status` using the current buyer or guest session. Laravel returns the invoice code as a string. A captured payment can arrive before the invoice reaches `"3"` (paid). The [return page](src/app/features/checkout/payment-return/payment-return.component.ts) waits for the invoice and recognizes closed invoices too. Pending checks run after 2, 3 and 5 seconds, then every 10 seconds for up to two minutes. After that, use **Check again**. If an explicit retry moves the invoice back to pending, automatic checks resume. These checks never initiate payment.

The homepage and product detail fetch scheduled banners with the normal storefront requests. Open pages refresh at the next published start returned by the API and remove expired banners automatically. Banner artwork adapts to the screen size when a mobile image is available. Authored store copy shares the homepage hero with the lead eligible campaign. Without authored copy, an active hero banner supplies the headline. The other eligible banners follow before the category grid. The enabled Brand Wall shows active tenant brands to all shoppers. Empty optional sections collapse, and New Arrivals distinguishes a confirmed empty catalogue from unavailable data.

## Engineering notes

Cart and checkout use [cartVariantLabel](src/app/features/commerce-common/product-adapters.ts) for the same variant description. Payment history and invoice detail share [payment status tones](src/app/domain/enums/order-status.enum.ts) and use the translated status when the server omits its label. [Confirmation tests](src/app/features/checkout/checkout-recovery.component.spec.ts) cover mixed-language vendor names.

Home sections and journal entries use published store content. Keep interface labels in both [language catalogues](public/i18n) and their source fragments. Run `bun run i18n:check` after changing either language. Remove retired keys from the fragments and the merged catalogues together.

Storefront language files are bundled as separate, fingerprinted JavaScript chunks. The browser requests the selected language on entry and downloads the other language on a switch. Source JSON and translation fragments stay out of the static build. If the initial Arabic catalogue fails to load, English is used for that visit while the requested URL and saved choice stay intact.

The search palette, mobile drawer, guest prompt and image viewer share an on-demand loading boundary. The header and search shortcuts work before it loads. The footer keeps links available immediately and requests display currencies when it first enters view or receives keyboard focus. Profile still loads the currency pages it needs independently.

The storefront serves WOFF2 fonts and a subset of Remix Icon generated from [the icon map](src/app/shared/icons.ts). After updating that map or the locked Remix Icon version, run `uv run --no-project --with 'fonttools[woff]==4.69.1' python scripts/build-icon-subset.py` and commit the generated [glyph styles](src/styles/_icons.scss) and [font](src/styles/remixicon-subset.woff2). Ordinary builds use the checked-in files. The production build warns when initial scripts and styles exceed 495 kB and fails above 530 kB.

The footer reserves space for the back-to-top control at the start of the line in both reading directions. When changing its size or position, check the copyright line on a long page at 320 px and desktop widths.

- **Zoneless change detection** on Angular 22 signals — no ` zone.js`, no `NgZone`
- **Typed API layer** — every endpoint behind a feature API service; response envelopes normalized once
- **Tenant identity** — interceptor pins `X-Tenant-ID` where configured, otherwise the domain decides
- **Server-side paging everywhere** — the design system was ported from a dashboard template, but paging stays server-side like the API demands
- **Wallet/loyalty contract** — preview → `policy_checksum` → apply, with `Idempotency-Key` headers to make double-taps safe

## Run locally

Start a [locally seeded CartJoin API](https://github.com/mahmoudkhairy159/CartJoin-Backend) first. Use Node.js 24.15+ (24.x) and Bun 1.3+ with the checked-in lockfile.

In `src/environments/environment.development.ts`, set `apiBaseUrl` to `http://localhost:8000/api/user/v1`. Match `tenantId` to the local store you seeded.

```bash
bun install --frozen-lockfile
bun run start
```

Open `http://localhost:4200/auth/sign-in` and sign in with a local customer account you created in the development database.

Run these checks in a separate terminal.

```sh
bun run typecheck
bun run test --watch=false
```

## The platform

CartJoin also includes a [merchant platform](https://github.com/mahmoudkhairy159/CartJoin-Platform-Frontend) and these companion repositories.

[Platform core (Laravel 12)](https://github.com/mahmoudkhairy159/CartJoin-Backend) · [Admin dashboard](https://github.com/mahmoudkhairy159/CartJoin-Admin-Dashboard-Frontend) · [Tenant back office](https://github.com/mahmoudkhairy159/CartJoin-Tenant-Dashboard-Frontend) · [Vendor portal](https://github.com/mahmoudkhairy159/CartJoin-Vendor-Dashboard-Frontend)

---

<div align="center">

Built and maintained by [Mahmoud Khairy](https://github.com/mahmoudkhairy159)

</div>

### Local payment outcome preview

When the backend runs in local/testing with `PAYMENT_TEST_ADAPTER_ENABLED=true`, its Paymob method is marked as a test adapter. Checkout confirmation and Account → Payments show **Simulate success / Simulate decline** only for eligible local test attempts. No card data or real funds are involved. Simulation results use the existing order and invoice events. The first verified decline sets the retry deadline. An eligible buyer can retry the same invoice until that deadline, unless a required hold lapses or the server closes eligibility earlier. After the deadline, reconciliation cancels unpaid orders and releases remaining holds. Protected ownership and current-store checks remain mandatory.

From Account → Payments, `POST orders/{id}/pay` uses the server-provided retry target and sends `payment_gateway`. Invoice recovery uses `POST invoices/{id}/resume-payment` with an optional `provider` when the buyer selects a method. The storefront accepts current string payment statuses and older numeric responses. Credit notes display `credit_note_number`, `grand_total` and the invoice currency. Issuance alone does not prove funds were returned.

Validated with focused outcome-retry UI coverage, Angular development/production builds, bilingual key parity, and browser checks of English/Arabic success and decline screens. Live provider activation and deployment remain separate.

## Serving crawlable storefront pages

Build with `bun run build`, set `STOREFRONT_API_ORIGIN` to the trusted Laravel origin and set `STOREFRONT_SITES` to a JSON list of public origins and their resolved tenant IDs. For example, a local entry can use `[{"origin":"http://demo.localhost:8080","tenantId":1}]`. The API origin must use the neutral backend host recognized by Laravel. The local seeded backend uses `http://localhost:8000`. Configure an entry for each allowed storefront host and keep its mapping aligned with Laravel tenancy.

Run `bun run serve:ssr` from the storefront checkout with the Angular build and production Bun dependencies installed. The renderer listens on loopback port 4305 by default. Route storefront traffic in this order.

1. Forward `/api/`, `/robots.txt` and `/sitemap*.xml` to Laravel with the storefront host or its trusted channel mapping.
2. Serve static assets and private application routes from the Angular build. Private routes include `/auth`, `/account`, `/cart`, `/wishlist`, `/checkout`, `/order-drafts`, `/track` and `/maintenance`. Set `X-Robots-Tag: noindex, nofollow` on their HTML responses.
3. Forward `/preview/cms/:token`, `/preview/cms-editor` and all remaining public GET and HEAD document requests to the renderer with their original Host header. This includes arbitrary old paths and `/pages/:slug`. Suppress path and query logging for preview requests. Preserve renderer status, body, Location and cache headers, including custom 404 bodies.

The renderer returns real 301/302 responses from the tenant redirect resolver, 404 for missing pages, 410 for known retirements and 503 when an upstream read fails. It emits crawlable HTML for home, shop, product, CMS and public directory pages. Vendor, flash sale and FAQ detail URLs are checked against the guest API before the renderer serves them. `PORT` and `STOREFRONT_INDEX` override the listener port and built index file. An unrecognized host returns 404.

Locale-specific primary URLs and alternates come from the storefront API. The renderer and Angular use the same presentation rules. The base shop and clean single-category or single-brand listings can be indexed. Search, sorting, additional facets and pages beyond the first get noindex and a canonical pointing to the corresponding clean listing. Use an explicit `?lang=en` or `?lang=ar` URL when sharing a specific language.

Forward `/preview/cms-editor` to the renderer for the CMS editing iframe. It sends `private, no-store`, `noindex, nofollow` and a `frame-ancestors` policy bound to the exact requesting dashboard origin. The proxy must preserve that policy and permit framing from that origin on this route. For custom Admin or Tenant dashboard hosts, set `STOREFRONT_CMS_EDITOR_ORIGINS` to their JSON array of origins and put the same origins in the Angular environment's `cmsEditorPreviewOrigins` before building. Local dashboard and storefront origins can pair with each other. Angular validates the frame source, origin, nonce and tenant key before applying temporary editor content.

Home and product HTML include eligible banner copy and safe links. Angular adds the responsive artwork after bootstrap.

Run `node --test scripts/render-storefront.test.mjs` to check the host boundary and HTML responses.

For a storefront channel, set the site's optional `apiOrigin` in
`STOREFRONT_SITES` to its trusted API hostname. Route browser calls to
`/api/user/v1` through that same channel and preserve its configured hostname
at Laravel. Register a custom API hostname in Laravel's
`TENANCY_STOREFRONT_CHANNEL_HOSTS` map. When the guest API and redirect resolver
miss a product on a channel, the renderer sends a generic 404 noindex app shell.
The browser can boot Angular and check the signed-in buyer's catalog without
exposing whether the URL matches a restricted product to a guest or crawler.
