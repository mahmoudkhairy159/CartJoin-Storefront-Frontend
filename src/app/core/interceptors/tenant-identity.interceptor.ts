import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { TenantService } from '@core/tenant/tenant.service';
import { isApiRequest } from './api-request';

/**
 * Stamps `X-Tenant-ID` on every API call when the tenant is pinned by
 * configuration. On a real tenant host the header is omitted and the backend
 * resolves the tenant from the subdomain (`StorefrontTenantResolver`) — if
 * both were sent they would have to agree, so we never send a guess.
 */
export const tenantIdentityInterceptor: HttpInterceptorFn = (request, next) => {
  const tenantId = inject(TenantService).tenantId();
  if (!isApiRequest(request) || !tenantId) {
    return next(request);
  }
  return next(request.clone({ setHeaders: { 'X-Tenant-ID': tenantId } }));
};
