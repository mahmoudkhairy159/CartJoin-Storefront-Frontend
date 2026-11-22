# Storefront UI upgrade

## The Shop Window

The tenant's published store statement and lead campaign share a gradient drawn from the store's active palette. The lead artwork keeps its composition with a short caption and one linked offer action beneath it. The statement reads first on small screens, where the supporting promotions and product arrivals are swipeable. Other eligible promotions follow in the existing banner order before the image-led category grid. New Arrivals, Flash Sale and Vendors retain the original card treatments, countdown and vendor links. Brands joins Shop in the existing navigation. Noir and Ivory, English and Arabic, and the shopper's reduced-motion preference govern the smaller color and movement changes on the other pages.

Empty optional homepage sections collapse. New Arrivals shows a localized empty state once the catalogue response confirms there are no products to display. Loading and request failures have their own presentations, and a failed arrivals request offers a retry. If category artwork fails, the tile uses the configured icon or keeps the category link as text.

## Settings and content sources

| Element or setting | Resolution and default | Tenant Dashboard | Admin Dashboard |
| --- | --- | --- | --- |
| Store identity | Published `design.site_name`, `design.logo_url` and `design.chrome`. Legacy storefront logo and favicon supply fallbacks. Existing generic label and blank favicon apply when absent. Entity SEO and product imagery take precedence over the default share image. | Storefront Design, Storefront Settings | Storefront Settings viewer |
| Colors, fonts, radius and mode | Published four colors per mode, then Noir/Ivory tokens. Runtime roles guard foreground contrast. Shared tokens supply typography and radii. Shopper preference determines mode before the design fallback and OS. The design API has no writable default-mode field. | Storefront Design colors. Shopper toggles mode. | Resolved live theme defaults are unavailable. |
| Localized hero | Published `design.hero` copy and button labels appear beside the lead campaign when supplied. The split hero shows Shop by default and adds Vendors when a secondary label is provided. Without authored copy the lead hero banner can supply the headline. The existing localized standalone hero and both links remain available when there is no eligible campaign. | Storefront Design and preview, Banners | Banner create and edit for the selected tenant |
| Home layout and visibility | `design.sections` controls visibility. The separate Home Layout builder saves ordered banner placements, featured categories and featured product groups. Those ordered groups reach the server composition; Angular has no safe way to distinguish its existing fallback from an identical saved list. | Storefront Design, Home Layout | Storefront Settings viewer |
| Localized template and editorial copy | Existing `design.templates` headings and descriptions for supported routes plus Home chapters, ribbon, story, quote and brand wall. Brand wall uses its existing translation when customized copy is absent. The existing `trust` toggle has no live section or content mapping. | Storefront Design | Storefront Settings viewer for settings it already exposes |
| Announcement and campaigns | Announcement enablement, locale text, pages, link and expiry come from Storefront Settings. Tenant-owned banners supply placement, translated content, desktop/mobile media, schedule, destination and publication. The illustrated lead uses the title and subtitle, with the description as the subtitle fallback. Schedule and measurement attribution use the existing banner fields. | Storefront Settings, Storefront Design and Banners | Tenant-scoped Banners |
| Category media | Existing `image_url` as landscape artwork, then existing `icon_url`, then the localized category name. Load errors keep the tile stable. Counts and links use current catalogue records. | Category create and edit | Category create and edit for the selected tenant |
| Catalogue, prices and vendors | Product media, availability, compare prices and approved seller records come from the existing catalogue. The enabled Brand Wall shows active brands to guests and signed-in shoppers using the same tenant-scoped catalogue as the Brands directory. Featured, newest, trending and sponsored placements retain their current sources. | Products, Brands, Tenant Vendors | Products, Brands, Vendors, Tenant Vendors |
| Flash and promotions | Existing flash campaign, API clock, offer availability, eligible prices and promotion rules. The home promotions visibility flag governs the existing flash and promo surfaces. | Flash Sales, Promotions | Flash Sales |
| Menus and footer | Published localized header/mobile/footer menus, policy links from published CMS pages, and tenant socials and copyright. Brands appears in the standard store navigation, with a matching authored mobile link taking its place when present. | Navigation Menus and Storefront Settings | CMS moderation and menu preview |
| Journal and pages | Published ordered journal placements and authored localized blocks. Static pages use published revisions, slug redirects, metadata and media. | CMS Pages, Content Blocks and Journal Placements | CMS moderation and associated previews |
| Help and pick-up | Published FAQs, branch addresses, hours, and existing pick-up flags. | FAQs, Branches | FAQs, Branches |
| SEO and preview | Existing server-rendered canonical, alternates, Open Graph, robots and entity structured data. Design draft and CMS preview still use the actual tenant-bound storefront. | SEO, Storefront Design and CMS editors | SEO oversight and CMS previews |
| Locale, currency, consent and access | Existing selected shopper preferences, available currencies, tenant default locale, consent flags, separate shopping measurement policy, maintenance and checkout/access policy. | Settings and Storefront Settings | Operational settings and the existing provisioning registry |
| Platform default precedence | Admin commerce provisioning defaults apply in the existing provisioner. Live tenant storefront design currently resolves published tenant settings and bundled fallbacks. A platform-wide live appearance tier would require an approved backend contract. | Storefront Design | Platform Settings, Storefront Settings viewer |

### Changes to existing settings

| Setting | Default | Tenant control | Admin control |
| --- | --- | --- | --- |
| `design.hero` | Existing localized standalone fallback. The split hero shows one Shop button by default and uses an authored secondary label when supplied. | Storefront Design | Tenant-scoped Banners supplies campaign content. |
| `design.sections.brand_wall` | Uses the existing visibility rule. A visible wall with active brands is available to guests and signed-in shoppers. | Storefront Design and Brands | Tenant-scoped Brands |
| Category image and icon | Optional. An image, then an icon, then the category name supplies the visual. | Categories | Categories |
| `design.templates.home_brand_wall` | Existing translated heading and no custom description. | Storefront Design template copy | Existing review/inspection surfaces. |

These changes reuse persisted fields. No schema or data migration is required.

## Shared components

- ThemeService and global typography, buttons, fields, selection, focus, reduced-motion browse transitions, status surfaces and empty states.
- Header navigation and authentication layout.
- Home promotion shelf and tile, category tile, flash block and vendor presentation.
- ProductCard, product image and purchase layouts, shop filter rail, order summary and account navigation.
- Dashboard AvatarField opt-in artwork previews for categories and banners. Profile and other avatar callers retain their existing layout.
- Server-rendered hero presentation and existing CMS preview bridge.

## Coverage

**Verified** means the listed scenario was rendered or exercised against the local production bundle with isolated fixtures. The fixtures use read-only public catalogue samples where available. Live publish and cross-tenant persistence require configured non-production tenants and accounts. **Blocked** records the exact missing capability or unexercised acceptance condition.

### Storefront

| Screen or state | Route or entry | Settings or verification focus | Status |
| --- | --- | --- | --- |
| Home | / | Localized statement, compact lead campaign, promotion order, category images/icons, arrivals, flash, vendors, brands and editorial | Verified. Chrome exercised authored and legacy tenant variants, image and icon fallbacks, guest brands, single and multiple items, disabled sections, and empty, loading, partial and failed responses, including retry. SSR preserved campaign order and metadata. |
| Shop listing | /shop | Template copy, catalogue and pagination | Verified. Browser route or state fixture. |
| Category listing | /shop?categoryId=… | Tenant category filter, cards and metadata | Verified. Browser route or state fixture. |
| Brand-filtered listing | /shop?brandId=… | Brand filter and cards | Verified. Browser route or state fixture. |
| Vendor-filtered listing | /shop?vendorId=… | Vendor filter and visibility | Verified. Browser route or state fixture. |
| Search results | /shop?search=… | Query, results and zero results | Verified. Browser route or state fixture. |
| Filters and sorting | Shop rail, sheet and sort popover | Focus, apply/reset and responsive layouts | Verified. Browser route or state fixture. |
| Product detail | /product/:slug | Media, price, variants, product banner and purchase controls | Verified. Browser route or state fixture. |
| Brands directory | /brands | Catalogue brand data and gated or empty presentation | Verified. Browser route or state fixture. |
| Vendor directory | /vendor | Approved vendor records and logos | Verified. Browser route or state fixture. |
| Vendor storefront | /vendor/:slug | Vendor identity, fulfillment information and shelf | Verified. Browser route or state fixture. |
| Flash list | /flash | Active and upcoming offers | Verified. Browser route or state fixture. |
| Flash detail | /flash/:slug | Price and scheduled countdown | Verified. Browser route or state fixture. |
| Journal | /journal | Published block placements and authored links | Verified. Browser route or state fixture. |
| Standalone journal article | CMS page from an authored link | No dedicated article route | Blocked. No dedicated article route exists. Authored destinations are covered through CMS pages. |
| Static page | /page/:slug | Localized CMS content and metadata | Verified. Localized fixture content plus server-rendered metadata checks. |
| Legacy CMS alias | /pages/:slug | Redirect to canonical page | Verified. Browser route or state fixture. |
| Private CMS preview | /preview/cms/:token | Preview content and noindex | Verified. Local token content rendered. SSR assert confirmed private metadata. |
| CMS editor preview | /preview/cms-editor | Tenant-bound editor iframe and draft content | Verified. Admin CMS page preview displayed the local fixture through the real storefront iframe in English desktop and Arabic mobile. |
| Cart | /cart | Guest and signed-in baskets, totals and empty state | Verified. Empty guest and fixture buyer basket routes rendered. |
| Checkout address | /checkout | Existing address options, fields and summary | Verified. Local checkout exercised address, delivery, payment, review and confirmation in all 12 configurations. |
| Checkout delivery | /checkout | Method choice, quote and summary | Verified. Local API returned a delivery quote and the real step accepted it. |
| Checkout payment | /checkout | Existing payment choice and summary | Verified. Local payment selection. Live provider actions require staging. |
| Checkout review | /checkout | Order summary and submit affordance | Verified. Local review stepped through an intercepted order submission. |
| Order confirmation | /checkout/confirm/:invoiceId | Checkout result and guest invitation | Verified. Confirmation rendered after the mock checkout request. |
| Gateway return | /checkout/payment-return | Polling, completion and failure | Verified. Polling route smoke against a local fixture. Live provider outcomes require staging. |
| Order draft | /order-drafts/:id | Signed-in buyer draft | Verified. Browser route or state fixture. |
| Guest tracking lookup | /track | Lookup, challenge and returned parcel status | Verified. Browser route or state fixture. |
| Tracking detail | /track/:orderNo | Guest reference and signed-in view | Verified. Browser route or state fixture. |
| Sign in | /auth/sign-in | Localized form and preference controls | Verified. Browser route or state fixture. |
| Password recovery | /auth/forgot | Identity form and request | Verified. Browser route or state fixture. |
| Verification | /auth/verify | Code entry using recovery flow | Verified. Browser route or state fixture. |
| Password reset | /auth/reset | Reset form after prior verification | Verified. Browser route or state fixture. |
| Account overview | /account | Navigation and buyer state | Verified. Browser route or state fixture. |
| Orders | /account/orders | Order list and pagination | Verified. Browser route or state fixture. |
| Invoice | /account/invoices/:id | Invoice and totals | Verified. Browser route or state fixture. |
| Returns | /account/returns | Returns history and request flow | Verified. Returns route rendered across the matrix. Return submission remains blocked without a staging order eligible for a return. |
| Return detail | /account/returns/:id | Shipment and refund status | Verified. Local detail route rendered across the matrix. Real shipment and refund transitions require staging data. |
| Wishlist | /account/wishlist | Shared cards and buyer access | Verified. Browser route or state fixture. |
| Reviews | /account/reviews | Review state and buyer access | Verified. Browser route or state fixture. |
| Wallet | /account/wallet | Balance and activity | Verified. Browser route or state fixture. |
| Loyalty | /account/loyalty | Points and history | Verified. Browser route or state fixture. |
| Gift cards | /account/gift-cards | Balance and activity | Verified. Browser route or state fixture. |
| Buy gift card | /account/gift-cards/buy | Existing form | Verified. Browser route or state fixture. |
| Gift card purchase | /account/gift-cards/purchases/:publicId | Purchase detail | Verified. Browser route or state fixture. |
| Payments and refunds | /account/payments | Payment and refund history | Verified. Browser route or state fixture. |
| Profile | /account/profile | Profile, sessions, preferences and linked accounts | Verified. Browser route or state fixture. |
| Address book | Within Profile | Address list and default state | Verified. Browser route or state fixture. |
| Address form | Within Profile | Add and edit controls, focused fields and validation | Verified. Existing-address Edit and Add Address both opened and canceled across 12 configurations. Live persistence requires staging. |
| Notifications | /account/notifications | Activity and zero state | Verified. Browser route or state fixture. |
| Support ticket list | /account/support | Ticket data and empty state | Verified. Browser route or state fixture. |
| Support ticket creation | Within Support | Form, validation and attachments | Verified. The local POST returned a new ticket, which became the selected ticket. Live attachment upload requires staging. |
| Support ticket conversation | Within Support | Customer description, staff reply and attachments | Verified. Two fixture tickets and an existing staff reply rendered and could be selected across the matrix. |
| Help centre | /faqs | Tenant categories and accordion | Verified. Browser route or state fixture. |
| Branches and pick-up | /branches | Images, hours and pick-up badge | Verified. Browser route or state fixture. |
| Checkout pick-up selection | No current checkout route or step | Existing pick-up information appears under Branches | Blocked. Checkout currently has no pick-up selector. Branch pick-up information has its own row. |
| Maintenance | /maintenance | Tenant message and published appearance | Verified. Browser route or state fixture. |
| Not found | Wildcard route | Existing recovery link and template copy | Verified. Browser route or state fixture. |
| Header, footer and mobile navigation | Storefront shell | Logo, menus, currency, locale, theme and keyboard | Verified. Shell rendered on the fixture matrix. Local dashboard preview confirmed tenant-specific title and appearance. |
| Search palette | Header and keyboard shortcut | Focus trap, Escape, search and results | Verified. Browser route or state fixture. |
| Cookie banner | Storefront shell | Tenant consent enablement | Verified. Cookie choice persists on reload in local Chrome. |
| Shopping measurement modal | Storefront shell and footer | Separate measurement policy and preferences | Verified. The enabled local fixture exercised admission, reopening, Tab trapping, Escape and trigger focus restoration. |
| Guest sign-in sheet | Existing gated actions | Focus return and session gate | Verified. Guest wishlist opened the sheet, Escape closed it and focus returned. |
| Size guide drawer | Product detail | Existing product size guide content | Verified. Available and unavailable rows, localized dialog name, initial focus, focus trap, Escape and trigger restoration. |
| Payment proof drawer | Account payments | Payment proof form and issue states | Verified. An eligible fixture payment opened the drawer, selected a test PDF, enabled Submit and dismissed on Escape. Live proof submission requires staging. |
| Image lightboxes | Product, CMS, support and returns | Image and attachment interactions | Verified. Product image opened, closed on Escape and restored focus. Attachment-specific lightboxes require fixture data for their routes. |
| Loading and empty states | Across routes | Reserved dimensions, skeletons and recovery | Verified. Home and shop route checks exercised loading and discovery fixtures included empty search and cart. |
| Error and unavailable states | Across routes | 404, validation, unavailable features and API errors | Verified for missing routes and local API failures. Brands, Vendors, Journal and FAQ show localized messages with Retry. Vendor detail distinguishes a 404 from a failed request and retries its product or address section independently. Branches and Flash also offer retry. Full policy denial and provider failure coverage requires connected staging fixtures. |
| Transient feedback | Toasts and action confirmations | Success and failure messages and reduced motion | Blocked for exhaustive feedback verification. The local checkout and tracking flows exercised their completion states. |

### Dashboard

| App | Screen | Route | Settings or verification focus | Status |
| --- | --- | --- | --- | --- |
| Tenant | Storefront Design | /storefront/design | Existing draft and preview guidance | Verified. Built dashboard and loopback fixture. |
| Tenant | Home Layout | /storefront/home | Clarifies current saved-order scope | Verified. Built dashboard and loopback fixture. |
| Tenant | Banner create | /banners/new | 3:2 artwork preview and localized guidance | Verified. Built dashboard and loopback fixture. |
| Tenant | Banner edit | /banners/:id/edit | Existing media and upload previews | Verified. Built dashboard and loopback fixture. |
| Tenant | Category create | /categories/new | 3:2 artwork and contained icon previews | Verified. Built dashboard and loopback fixture. |
| Tenant | Category edit | /categories/:id/edit | Existing image and icon update or removal | Verified. Built dashboard and loopback fixture. |
| Tenant | Storefront Settings | /storefront/settings | Announcement and footer | Verified. A fixture save updated only the selected store's footer. |
| Tenant | CMS page create | /cms/pages/new | Real storefront iframe consumes shared presentation | Verified. Unsaved English and Arabic page title and body appeared in the storefront iframe. |
| Tenant | CMS page edit | /cms/pages/:id/edit | Real storefront iframe, localized content and media | Verified. The iframe displayed the fixture page in English and Arabic. |
| Tenant | CMS content block create | /cms/content-blocks/new | Real storefront iframe and optional media | Verified. Unsaved localized content appeared in the storefront iframe. |
| Tenant | CMS content block edit | /cms/content-blocks/:id/edit | Real storefront iframe and optional media | Verified. Unsaved localized copy updated in the real iframe. |
| Tenant | Journal placements | /cms/content-blocks | Ordered use of existing CMS blocks | Blocked for connected verification. No scoped staging session or connected fixture for this screen. |
| Tenant | Navigation menu create | /cms/navigation-menus/new | Real preview and locale-specific links | Verified. The authored mobile Brands link appeared once in the English and Arabic iframe. |
| Tenant | Navigation menu edit | /cms/navigation-menus/:id/edit | Real preview and ordered header/mobile/footer links | Verified. The mobile iframe kept the authored Brands label and a single Brands destination in English and Arabic. |
| Admin | Storefront Settings viewer | /storefront-settings | Read-only distinction and selected tenant | Verified. Built dashboard and loopback fixture. |
| Admin | Banner create | /banners/new | 3:2 artwork previews and selected tenant | Verified. Built dashboard and loopback fixture. |
| Admin | Banner edit | /banners/:id/edit | Existing media and upload previews | Verified. Built dashboard and loopback fixture. |
| Admin | Category create | /categories/new | 3:2 artwork and contained icon previews | Verified. Built dashboard and loopback fixture. |
| Admin | Category edit | /categories/:id/edit | Existing image and icon update or removal | Verified. Built dashboard and loopback fixture. |
| Admin | CMS page preview | /cms/pages/:id | Public iframe and tenant-scoped moderation | Verified. The real iframe displayed local fixture content in English desktop and Arabic mobile. |
| Admin | CMS content block preview | /cms/content-blocks/:id | Public iframe and tenant-scoped moderation | Verified. The iframe displayed the fixture content block in English and Arabic. |
| Admin | CMS navigation preview | /cms/navigation-menus/:id | Public iframe and tenant-scoped moderation | Verified. The mobile iframe preserved the authored brand link and applied RTL. |
| Admin | Platform Settings | /platform-settings | Existing commerce provisioning defaults | Blocked for connected verification. No scoped staging session or connected fixture for this screen. |
| Admin | Live platform visual defaults | No route or endpoint | Requires a platform appearance contract | Blocked. Live platform defaults are outside the current contract. |

## Verification evidence

- Production builds and TypeScript checks passed in all three apps. All 199 storefront unit tests passed. Storefront i18n parity passed for 1,854 keys, and SSR preserved canonical URLs, localized alternates, Open Graph and JSON-LD. The storefront initial bundle was approximately 441 kB raw and 117 kB estimated transfer in the production build.
- The storefront has no configured lint target. The two dashboard changed-file lint checks passed. Repository-wide lint found existing errors in unrelated files, 78 in Tenant Dashboard and 1 in Admin Dashboard. A line-ending-normalized Prettier comparison confirmed existing formatting debt after formatting the files that gained a new issue.
- Chrome public-route coverage exercised two fixture origins at 390, 820 and 1440 px in English and Arabic, Noir and Ivory. It covered authored and legacy store settings. The account and commerce fixture exercised checkout through confirmation and signed-out order tracking through an intercepted verification response. Targeted checks covered verification-code auto-submit, shop filters, reduced motion, cart quantity, and form and drawer keyboard behavior.
- The final Home run passed 44 browser scenarios from 320 to 1440 px. The 320, 360 and 390 px checks exercised touch swipes on both horizontal rails, menu open and close, category touch target sizes, and navigation from the main Shop button. The same build was rendered against the supplied desktop proportions and inspected on an Arabic phone layout.
- The non-home release review covered shopping, account, and public discovery pages in Chrome. A follow-up checked cart and checkout wording in English and Arabic with zero, one and two vendor groups, including placement for the populated fixtures.
- Discovery error handling passed 68 Chrome scenarios at 390 and 1440 px in English and Arabic. The fixtures exercised retry after server and network failures, preservation of filters, search and pagination, independent FAQ and vendor sections, genuine empty responses, and vendor 404 responses.
- Dashboard Chrome checks passed 44 checkpoints and nine CMS iframe cases. A banner edit in Admin and a design publication and footer settings save in Tenant updated only their target fixture. The fixture opened both built dashboards, the real storefront popup, and two storefront origins. It also exercised replacement uploads and the full-image dialog.
- Connected staging verification remains blocked. There is no running development Laravel instance or scoped staging session available for actual two-tenant persistence, CMS publishing, payment-provider completion or SMS delivery. The visual change uses existing fields, so there is no migration to execute.

## Remaining decisions

- Rendering all Home Layout sections in tenant order, while retaining existing tenant fallbacks, needs a contract for the effective layout and for distinguishing explicit order from fallback.
- Admin-managed live visual defaults need a separate contract for storage, validation, tenant field inheritance and preview. The affected screens are Admin Platform Settings and Storefront Settings and Tenant Storefront Design, plus the published design resolver.
- Trust visibility and the existing category-top, popup and sticky-side banner placements have no storefront renderer. Explicit content and placement behavior are needed before those controls can take effect.
