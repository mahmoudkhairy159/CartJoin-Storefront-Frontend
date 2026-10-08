import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';

import { SessionStore } from '@core/auth/session.store';

/** Signed-in customers skip the auth screens. */
export const guestGuard: CanMatchFn = () => {
  return inject(SessionStore).isAuthenticated() ? inject(Router).createUrlTree(['/account']) : true;
};
