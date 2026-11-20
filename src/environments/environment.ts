/**
 * Production default: the storefront is served from the tenant's own host
 * (e.g. `noor.example.com`) and the API from the same origin, so a relative
 * root avoids CORS and the backend resolves the tenant from the subdomain.
 *
 * This application is the client for the Laravel `user-api` guard only
 * (`/api/user/v1`). See `core/tenant/tenant.service.ts` for how the tenant is
 * identified on every request.
 */
export const environment = {
  apiBaseUrl: '/api/user/v1',
  /**
   * Optional explicit tenant. When set, every API request carries
   * `X-Tenant-ID`; when empty the backend resolves the tenant from the host
   * subdomain (`tenants.code`). Both must agree if both are present.
   */
  tenantId: '' as string,
  designPreviewOrigins: ['https://tenant-cart-join.mahmoud-khairy.com'] as readonly string[],
  cmsEditorPreviewOrigins: [
    'https://tenant-cart-join.mahmoud-khairy.com',
    'https://admin-cart-join.mahmoud-khairy.com',
  ] as readonly string[],
  devTools: false as boolean,
  /**
   * Never ship stock photos as a tenant's products in production: media-less
   * products show the neutral placeholder (`ri-image-line` on `--sunken`).
   */
  placeholderImages: false as boolean,
} as const;
