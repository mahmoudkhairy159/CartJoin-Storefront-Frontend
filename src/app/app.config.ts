import { registerLocaleData } from '@angular/common';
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
import { localeInterceptor } from '@core/interceptors/locale.interceptor';
import { tenantIdentityInterceptor } from '@core/interceptors/tenant-identity.interceptor';
import { ThemeService } from '@core/preferences/theme.service';
import { routes } from './app.routes';

// Arabic date/number formatting for DatePipe + formatDate (RTL surfaces).
registerLocaleData(localeAr);

/**
 * The stored language at bootstrap. I18nService reloads the document on
 * switch, so a static read here is enough for `LOCALE_ID` to follow the UI
 * language (Arabic dates/numerals on RTL surfaces, Latin otherwise).
 */
const storedLanguage = (): 'en' | 'ar' => {
  try {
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
      return inject(AuthService).restore();
    }),
  ],
};
