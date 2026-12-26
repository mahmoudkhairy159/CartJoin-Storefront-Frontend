import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { Subject, of, throwError } from 'rxjs';

import englishCatalog from '../../../../public/i18n/en.json';
import arabicCatalog from '../../../../public/i18n/ar.json';
import { CatalogApi } from '@core/api/catalog.api';
import { Paginated } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Branch } from '@domain/models/storefront.model';
import { BranchesComponent } from './branches.component';

describe('Storefront branch translations', () => {
  it.each(['en', 'ar'] as const)('offers a translated retry after a failed request in %s', async (lang) => {
    const branches = vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('Branch lookup failed')))
      .mockReturnValueOnce(new Subject<Paginated<Branch>>());
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: CatalogApi, useValue: { branches } },
        { provide: PreferencesStore, useValue: { language: signal(lang) } },
      ],
    });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation(lang, lang === 'en' ? englishCatalog : arabicCatalog);
    translations.use(lang);
    const fixture = TestBed.createComponent(BranchesComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const retry = root.querySelector<HTMLButtonElement>('[role="alert"] button')!;
    expect(retry.textContent.trim()).toBe(lang === 'en' ? 'Retry' : 'إعادة المحاولة');
    retry.click();
    await fixture.whenStable();
    expect(branches).toHaveBeenCalledTimes(2);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('refreshes on language change and discards the response for the previous language', async () => {
    const language = signal<'en' | 'ar'>('en');
    const english = new Subject<Paginated<Branch>>();
    const arabic = { id: 1, name: 'فرع القاهرة' } as Branch;
    const pagination = { total: 1, per_page: 12, current_page: 1, last_page: 1, from: 1, to: 1 };
    const branches = vi.fn().mockReturnValueOnce(english).mockReturnValueOnce(of({ items: [arabic], pagination }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: CatalogApi, useValue: { branches } },
        { provide: PreferencesStore, useValue: { language } },
      ],
    });
    const fixture = TestBed.createComponent(BranchesComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(branches).toHaveBeenCalledTimes(1);

    language.set('ar');
    await fixture.whenStable();
    english.next({ items: [{ id: 1, name: 'Cairo branch' }], pagination });
    await fixture.whenStable();

    expect(branches).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('فرع القاهرة');
    expect(fixture.nativeElement.textContent).not.toContain('Cairo branch');
  });
});
