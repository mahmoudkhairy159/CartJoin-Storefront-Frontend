import { TranslateLoader, TranslationObject } from '@ngx-translate/core';
import { defer, map, Observable, throwError } from 'rxjs';

export class StorefrontTranslationLoader implements TranslateLoader {
  getTranslation(language: string): Observable<TranslationObject> {
    // The build hashes each catalog chunk so it stays in sync with the app that loads it.
    switch (language) {
      case 'en':
        return defer(() => import('../../../../public/i18n/en.json')).pipe(
          map((catalog) => catalog.default),
        );
      case 'ar':
        return defer(() => import('../../../../public/i18n/ar.json')).pipe(
          map((catalog) => catalog.default),
        );
      default:
        return throwError(() => new Error(`Unsupported storefront language: ${language}`));
    }
  }
}
