import { Injectable, signal } from '@angular/core';

import { environment } from '@env/environment';

/**
 * Identity of the storefront tenant for this deployment.
 *
 * Resolution order matches the backend's `StorefrontTenantResolver`:
 * 1. the authenticated token's tenant claim (server side),
 * 2. an explicit `X-Tenant-ID` (sent when `environment.tenantId` is set —
 *    local development, previews),
 * 3. the host subdomain (production: `noor.example.com` → tenants.code).
 *
 * The header is only ever the *configured* id; the storefront never guesses
 * one from the host so the two can never disagree.
 */
@Injectable({ providedIn: 'root' })
export class TenantService {
  private readonly tenantIdSignal = signal<string>(environment.tenantId);

  readonly tenantId = this.tenantIdSignal.asReadonly();

  /** The tenant code implied by the current host (informational only). */
  get hostCode(): string | null {
    if (typeof location === 'undefined') {
      return null;
    }
    const labels = location.hostname.split('.');
    if (labels.length < 3) {
      return null;
    }
    const first = labels[0];
    return first && first !== 'www' ? first : null;
  }
}
