import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';

import { SessionStore } from '@core/auth/session.store';

/** Account, cart, checkout and wishlist require a customer session. */
export const authGuard: CanMatchFn = (_route, segments) => {
  const session = inject(SessionStore);
  if (session.isAuthenticated()) {
    return true;
  }
  const returnUrl = '/' + segments.map((segment) => segment.path).join('/');
  return inject(Router).createUrlTree(['/auth/sign-in'], { queryParams: { returnUrl } });
};
