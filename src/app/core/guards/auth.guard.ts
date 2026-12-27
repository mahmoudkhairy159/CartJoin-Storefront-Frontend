import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';

import { SessionStore } from '@core/auth/session.store';

/** Account, order drafts and signed-in tracking require a customer session. */
export const authGuard: CanMatchFn = (_route, segments) => {
  const session = inject(SessionStore);
  if (session.isAuthenticated()) {
    return true;
  }
  const router = inject(Router);
  const state = router.currentNavigation()?.extractedUrl;
  const returnUrl = state ? router.serializeUrl(state) : '/' + segments.map((segment) => segment.path).join('/');
  return router.createUrlTree(['/auth/sign-in'], { queryParams: { returnUrl } });
};
