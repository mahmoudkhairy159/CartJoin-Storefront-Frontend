# CODING-STANDARDS.md — Storefront Frontend

Binding conventions for this repository. It is the customer-facing storefront
for the backend checkout `../CartJoin-Backend` on the `user-api` guard
(`/api/user/v1`). Use the app's existing theme and components for Noir,
Ivory, typography and icons. See `AGENTS.md` for repository guidance.

## Tenant & auth model
- The tenant is resolved by the backend from the host subdomain. Locally,
  `environment.tenantId` pins it and `tenant-identity.interceptor` sends
  `X-Tenant-ID`. Never derive the header from the host in the client.
- Cross-tenant resources are **404**, never 403 — 404 is a page state.
- Guests can browse the public catalog, categories, brands, vendors and
  FAQs. Cart and checkout use separate guest and customer credentials.
  Use `authGuard` for account pages (including wishlist), customer order
  drafts and signed-in tracking. Guest tracking verifies the order separately.
- Storefront sign-in uses the password flow. The old social sign-in endpoint
  returns 404. Linking Google to an existing account is a separate operation.
- Money is a DECIMAL **string** end-to-end; render with `MoneyPipe`, never
  `parseFloat`.

## Design system
- CartJoin "Noir & Ivory" (`design-unification/DESIGN.md`). `src/styles/_cartjoin-tokens.scss`
  is generated — copy, never edit. `src/styles/_tokens.scss` maps it: Ivory = light
  roles, Noir = dark roles on `html[data-theme]`; before ThemeService runs the OS
  `prefers-color-scheme` decides. Theme order: shopper choice → tenant
  `design.default_theme` → OS.
- Tenants override only `--paper`, `--ink`, `--accent`, `--accent-ink`; every other
  step (`--surface`, `--sunken`, `--hairline`, `--border`, `--control`, `--text`,
  `--muted`, `--accent-soft`…) is derived with `color-mix(in oklab)`. ThemeService
  guards accent contrast (on-accent text ≥ 4.5, accent text ≥ 4.5, focus ≥ 3).
  Fonts, radii and spacing are not tenant-overridable.
- Zero hex, px font sizes, literal radii or ad-hoc shadows in component SCSS: use
  `--cj-text-*`, `--cj-space-*`, `--radius-xs|sm|md|lg|full`, `--shadow-1|2|3`,
  `--dur-fast|base|slow` + `--ease`. Breakpoints: 480 / 768 / 1024 / 1280 / 1536 only
  (`max-width: 767.98px` etc.).
- Type: IBM Plex Sans (+ Plex Sans Arabic) 400/500/600 for UI and body (16px);
  `.display` = Fraunces 500 (Noto Naskh Arabic 600 in RTL) for section and product
  headings only; IBM Plex Mono for order refs, SKUs and codes. Self-hosted via
  `@fontsource/*` in `src/styles/_fonts.scss`.
- Components: one `.btn` family (primary accent 48px, `.ghost` secondary,
  `.quiet`, `.sm` 40px), one `.field`, one `.card`, `.chip` (44px), `.badge`,
  `.toggle` (real switch), one product tile (`app-product-card`). Focus ring
  2px `--focus` + 2px offset. Modals use `[appFocusTrap]`.
- Icons: Remix Icon via `<app-icon name="…" />` (`shared/icons.ts`; use `scripts/build-icon-subset.py`
  to regenerate the stylesheet and WOFF2 when adding a glyph). Directional icons mirror in RTL.
  No Unicode glyphs or emoji as icons.
- Motion: 120/200/320ms, press scale .98, image scale ≤ 1.03; one hero entrance;
  everything collapses under `prefers-reduced-motion`.
- Content: no fictional tenant copy, stock photos or unconfigured promises; tenant
  sections render only when the tenant supplied content. Products without media
  show the neutral `.media-fallback`.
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
4. Dev server on :4400 (design review: :4304) (`.claude/launch.json`) against the Laravel backend on :8000.
