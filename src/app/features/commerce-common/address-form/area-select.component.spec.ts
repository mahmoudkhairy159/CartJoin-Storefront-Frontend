import { FormControl } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { of, Subject } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { ReferenceApi } from '@core/api/reference.api';
import { Paginated } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { AreaEntry } from '@domain/models/customer.model';
import { AreaSelectComponent } from './area-select.component';

it('resolves an off-page address value and leaves earlier options visible during the next request', async () => {
  const later = new Subject<Paginated<AreaEntry>>();
  const reference = {
    areaPage: vi.fn((_level, _parent, page) => page === 1 ? of({
      items: [{ id: 1, name: 'First country' }],
      pagination: { current_page: 1, last_page: 2, total: 31, per_page: 30, from: 1, to: 30 },
    }) : later),
    area: vi.fn(() => of({ id: 99, name: 'Stored country' })),
  };
  TestBed.configureTestingModule({
    imports: [AreaSelectComponent],
    providers: [
      provideTranslateService(),
      { provide: ReferenceApi, useValue: reference },
      { provide: PreferencesStore, useValue: { language: () => 'en' } },
    ],
  });
  const fixture = TestBed.createComponent(AreaSelectComponent);
  fixture.componentRef.setInput('level', 'countries');
  fixture.componentRef.setInput('fieldId', 'country');
  fixture.componentRef.setInput('autocomplete', 'country');
  fixture.componentRef.setInput('control', new FormControl<number | null>(99));
  fixture.detectChanges();
  await fixture.whenStable();

  expect(reference.area).toHaveBeenCalledWith('countries', 99);
  expect(fixture.nativeElement.textContent).toContain('Stored country');
  fixture.componentInstance.page.set(2);
  fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toContain('First country');

  later.next({
    items: [{ id: 31, name: 'Next country' }],
    pagination: { current_page: 2, last_page: 2, total: 31, per_page: 30, from: 31, to: 31 },
  });
  fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toContain('Next country');
  expect(fixture.nativeElement.textContent).toContain('Stored country');
  expect(fixture.nativeElement.textContent).not.toContain('First country');
});
