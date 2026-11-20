/**
 * Local development: the Laravel backend (`../Laravel-Multitenancy-Ecommerce-Single-DB`)
 * runs on :8000 and the dev server on :4200, so the API root is absolute and
 * the tenant is pinned by id (there is no subdomain on localhost).
 */
export const environment = {
  apiBaseUrl: 'http://localhost:8000/api/user/v1',
  tenantId: '1' as string,
  designPreviewOrigins: [] as readonly string[],
  cmsEditorPreviewOrigins: [] as readonly string[],
  devTools: true as boolean,
  placeholderImages: false as boolean,
} as const;
