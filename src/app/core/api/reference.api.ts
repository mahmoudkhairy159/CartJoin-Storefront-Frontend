import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { AreaEntry, Currency } from '@domain/models/customer.model';
import { Branch, TermsConfig } from '@domain/models/storefront.model';
import { ApiClient } from './api-client.service';
import { ListEnvelope, asArray } from './storefront.api';

/**
 * Reference data shared by the layout and the checkout/address forms:
 * currencies, the Area module (country → state → city), tenant branches and
 * the legal texts from `configs/terms`. All public.
 */
@Injectable({ providedIn: 'root' })
export class ReferenceApi {
  private readonly api = inject(ApiClient);

  currencies(): Observable<Currency[]> {
    return this.api.get<ListEnvelope<Currency>>('currencies').pipe(map(asArray));
  }

  countries(): Observable<AreaEntry[]> {
    return this.api.get<ListEnvelope<AreaEntry>>('area/countries').pipe(map(asArray));
  }

  states(countryId: number): Observable<AreaEntry[]> {
    return this.api.get<ListEnvelope<AreaEntry>>(`area/states/country/${countryId}`).pipe(map(asArray));
  }

  cities(stateId: number): Observable<AreaEntry[]> {
    return this.api.get<ListEnvelope<AreaEntry>>(`area/cities/state/${stateId}`).pipe(map(asArray));
  }

  branches(): Observable<Branch[]> {
    return this.api.get<ListEnvelope<Branch>>('tenant-branches').pipe(map(asArray));
  }

  configsTerms(): Observable<TermsConfig | undefined> {
    return this.api.get<TermsConfig>('configs/terms');
  }
}
