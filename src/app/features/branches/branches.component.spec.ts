import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Branch } from '@domain/models/storefront.model';
import { BranchesComponent } from './branches.component';

describe('Storefront branch translations', () => {
  it('refreshes on language change and discards the response for the previous language', () => {
    const english = new Subject<Branch[]>();
    const arabic = { id: 1, name: 'فرع القاهرة' } as Branch;
    const branches = vi.fn().mockReturnValueOnce(english).mockReturnValueOnce(of([arabic]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: CatalogApi, useValue: { branches } },
      ],
    });
    const fixture = TestBed.createComponent(BranchesComponent);
    const preferences = TestBed.inject(PreferencesStore);
    fixture.detectChanges();

    preferences.patch({ language: 'ar' });
    fixture.detectChanges();
    english.next([{ id: 1, name: 'Cairo branch' } as Branch]);
    fixture.detectChanges();

    expect(branches).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('فرع القاهرة');
    preferences.patch({ language: 'en' });
  });
});
