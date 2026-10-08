import { Injectable } from '@angular/core';

import { SessionCredential } from './auth.models';

const KEY = 'noor.storefront.session';

/** localStorage persistence for the customer JWT (survives reloads and tabs). */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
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
