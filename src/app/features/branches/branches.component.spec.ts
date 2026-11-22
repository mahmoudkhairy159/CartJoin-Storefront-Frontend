import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { Paginated } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Branch } from '@domain/models/storefront.model';
import { BranchesComponent } from './branches.component';

describe('Storefront branch translations', () => {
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
