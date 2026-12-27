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
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  TitleStrategy,
  NavigationEnd,
  Router,
  provideRouter,
  withInMemoryScrolling,
  withViewTransitions,
} from '@angular/router';
import { provideTranslateLoader, provideTranslateService } from '@ngx-translate/core';

import { AuthService } from '@core/auth/auth.service';
import { I18nService } from '@core/i18n/i18n.service';
import { StorefrontTranslationLoader } from '@core/i18n/storefront-translation.loader';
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
    const root = document.documentElement;
    if (root.dataset['storefrontUrl']) {
      return (root.dataset['storefrontRequestLang'] ?? root.lang) === 'ar' ? 'ar' : 'en';
    }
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
      // I18nService selects the requested catalogue before the first render.
      // Pass a factory, not the class: esbuild minifies the loader to an
      // anonymous `class{` expression, which defeats @ngx-translate's
      // /^class\s/ isClass() heuristic and registers the class as a
      // useFactory — invoked without `new`, crashing the boot.
      loader: provideTranslateLoader(() => new StorefrontTranslationLoader()),
    }),
    provideRouter(
      routes,
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
      // Browse surfaces opt into a short transition in _motion.scss.
      withViewTransitions({ skipInitialTransition: true }),
    ),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    provideAppInitializer(() => {
      // Eager so <html lang/dir data-theme> are right on the very first paint.
      const i18n = inject(I18nService);
      inject(ThemeService);
      const document = inject(DOCUMENT);
      if (isCmsEditorPreview(document.location.pathname)) {
        return;
      }
      inject(Router).events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      ).subscribe((event) => {
        const locale = new URL(event.urlAfterRedirects, document.location.origin).searchParams.get('lang');
        if (locale === 'en' || locale === 'ar') void i18n.use(locale);
      });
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
