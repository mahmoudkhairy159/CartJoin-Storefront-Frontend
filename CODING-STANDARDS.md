# CODING-STANDARDS.md — Storefront Frontend

Binding conventions for this repository. It is the customer-facing storefront
for the backend checkout `../Laravel-Multitenancy-Ecommerce-Single-DB` on the
`user-api` guard (`/api/user/v1`). The visual source of truth is the design
prototype in that repo: `design/storefront/index.html` (Noir default, Ivory
light variant, Vero-style typography, Lucide icons).

## Tenant & auth model
- The tenant is resolved by the backend from the host subdomain. Locally,
  `environment.tenantId` pins it and `tenant-identity.interceptor` sends
  `X-Tenant-ID`. Never derive the header from the host in the client.
- Cross-tenant resources are **404**, never 403 — 404 is a page state.
- Guests may browse `storefront/*`, `product/products`, `search`, `cms`,
  `flash-sales`, `recommendations`, reviews. Cart, wishlist, categories,
  brands, vendors, FAQs and everything under `/account` need a session
  (`authGuard`). There is **no registration endpoint** — sign-in, social
  login and password reset only.
- Money is a DECIMAL **string** end-to-end; render with `MoneyPipe`, never
  `parseFloat`.

## Design system
- One system: tokens in `src/styles/_tokens.scss` (`--paper`, `--ink`,
  `--accent`, `--line`, radii, shadows, `--ease`). Zero hex/px-shadow literals
  in component SCSS. Ivory is `html[data-theme="ivory"]`.
- Type: `.display` (Bricolage 200–300) + one `<em>` italic Instrument Serif
  word per headline; `.vero` for UPPERCASE + lowercase italic emphasis;
  `.idx-lbl` for 10px/.26em micro labels. Arabic swaps to Readex Pro via
  `html[dir=rtl]`.
- Icons: `lucide-angular` only (`<lucide-icon name="…" />`, 1.5 stroke).
- Motion lives in `src/styles/_motion.scss` + `shared/effects/*` directives
  (`appReveal`, `appWords`, `appMagnetic`, `appTilt`, `appCountUp`,
  `appParallax`, `appStickyCta`). 800–1200ms entrances on `--ease`; every
  effect collapses under `prefers-reduced-motion`.
- Logical properties only (`inset-inline-*`, `padding-inline`, `margin-inline`)
  so RTL needs no overrides.

## Components
- Standalone, `ChangeDetectionStrategy.OnPush`, signals for state,
  `computed()` for derived values, `input()` / `output()` functions, `inject()`.
- No HTTP in components — feature `*.api.ts` services wrap `ApiClient`.
- `@for` always carries a stable `track`.
- Loading = skeleton (`.skel`), never a spinner. Errors: 404 → not-found
  state, 422 → `mapLaravelErrorsToForm`, others → one toast.
- `takeUntilDestroyed(this.destroyRef)` on every manual subscribe.

## i18n
- Every user-facing string through ngx-translate; `public/i18n/en.json` and
  `ar.json` must keep identical leaf sets. Backend-translated content
  (product names, labels) comes from the API via `Accept-Language`.

## Verification gates
Bun is the package manager (`angular.json` → `cli.packageManager: bun`);
use `bun` / `bunx`, never npm or yarn.

1. `node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit`
2. `bunx ng build`
3. `bunx ng test`
4. Dev server on :4400 (`.claude/launch.json`) against the Laravel backend on :8000.
