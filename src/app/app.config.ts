import { DOCUMENT, registerLocaleData } from '@angular/common';
import localeAr from '@angular/common/locales/ar';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  LOCALE_ID,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import {
  TitleStrategy,
  provideRouter,
  withInMemoryScrolling,
  withViewTransitions,
} from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';

import { AuthService } from '@core/auth/auth.service';
import { I18nService } from '@core/i18n/i18n.service';
import { TranslatedTitleStrategy } from '@core/i18n/translated-title.strategy';
import { authTokenInterceptor } from '@core/interceptors/auth-token.interceptor';
import { errorInterceptor } from '@core/interceptors/error.interceptor';
import { httpActivityInterceptor } from '@core/interceptors/http-activity';
import { localeInterceptor } from '@core/interceptors/locale.interceptor';
import { tenantIdentityInterceptor } from '@core/interceptors/tenant-identity.interceptor';
import { ThemeService } from '@core/preferences/theme.service';
import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { filter, forkJoin, of, take, timeout } from 'rxjs';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { routes } from './app.routes';

// Arabic date/number formatting for DatePipe + formatDate (RTL surfaces).
registerLocaleData(localeAr);

/** Initial language for Angular pipes at bootstrap. */
const storedLanguage = (): 'en' | 'ar' => {
  try {
    const requested = new URL(location.href).searchParams.get('lang');
    if (requested === 'ar' || requested === 'en') return requested;
    const prefs = JSON.parse(localStorage.getItem('noor.storefront.prefs') ?? '{}') as {
      language?: 'en' | 'ar';
    };
    return prefs.language === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
};

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useFactory: storedLanguage },
    provideHttpClient(
      withInterceptors([
        tenantIdentityInterceptor,
        authTokenInterceptor,
        localeInterceptor,
        errorInterceptor,
        httpActivityInterceptor,
      ]),
    ),
    provideTranslateService({
      fallbackLang: 'en',
      lang: 'en',
      loader: provideTranslateHttpLoader({ prefix: '/i18n/', suffix: '.json' }),
    }),
    provideRouter(
      routes,
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
      // Old page lifts out, new page rises in (see `_motion.scss` ::view-transition rules).
      withViewTransitions({ skipInitialTransition: true }),
    ),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    provideAppInitializer(() => {
      // Eager so <html lang/dir data-theme> are right on the very first paint.
      inject(I18nService);
      inject(ThemeService);
      if (isCmsEditorPreview(inject(DOCUMENT).location.pathname)) {
        return;
      }
      const auth = inject(AuthService).restore();
      const settings = inject(StorefrontSettingsStore);
      // Announcements and navigation can change the height of the storefront shell.
      const chrome = toObservable(settings.loaded).pipe(
        filter(Boolean),
        take(1),
        timeout({ first: 1500, with: () => of(false) }),
      );
      return forkJoin({ auth, chrome });
    }),
  ],
};
