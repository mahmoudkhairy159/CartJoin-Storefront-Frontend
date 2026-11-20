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
  /** Placeholder imagery used until the tenant's own media is available. */
  placeholderImages: true as boolean,
} as const;
