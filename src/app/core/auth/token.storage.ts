import { Injectable } from '@angular/core';

import { SessionCredential } from './auth.models';
import { environment } from '@env/environment';

const KEY = 'noor.storefront.session';

/** localStorage persistence for the customer JWT (survives reloads and tabs). */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
  private readonly guestKey = `cartjoin.guest.${environment.tenantId || 'host'}`;

  readGuest(): {token: string; expires_at: string} | null {
    try {
      const value = JSON.parse(localStorage.getItem(this.guestKey) || 'null');
      return typeof value?.token === 'string' && /^[a-f0-9]{64}$/.test(value.token)
        && Date.parse(value.expires_at) > Date.now() ? value : null;
    } catch { return null; }
  }

  writeGuest(value: {token: string; expires_at: string}): void {
    localStorage.setItem(this.guestKey, JSON.stringify(value));
  }

  clearGuest(): void { localStorage.removeItem(this.guestKey); }
  read(): SessionCredential | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<SessionCredential>;
      return typeof parsed.token === 'string' && typeof parsed.expiresAt === 'number'
        ? { token: parsed.token, expiresAt: parsed.expiresAt }
        : null;
    } catch {
      return null;
    }
  }

  write(credential: SessionCredential): void {
    localStorage.setItem(KEY, JSON.stringify(credential));
  }

  clear(): void {
    localStorage.removeItem(KEY);
  }
}
