import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { distinctUntilChanged, of, switchMap, tap } from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { AddressType } from '@domain/enums/order-status.enum';
import {
  AddressPayload,
  AreaEntry,
  CheckoutAddress,
  CustomerAddress,
} from '@domain/models/customer.model';
import { FieldErrorComponent } from '../field-error.component';

export type AddressFormGroup = FormGroup<{
  type: FormControl<number>;
  label: FormControl<string>;
  first_name: FormControl<string>;
  last_name: FormControl<string>;
  phone: FormControl<string>;
  address_line_1: FormControl<string>;
  address_line_2: FormControl<string>;
  country_id: FormControl<number | null>;
  state_id: FormControl<number | null>;
  city_id: FormControl<number | null>;
  postal_code: FormControl<string>;
}>;

export function createAddressForm(
  fb: NonNullableFormBuilder,
  seed?: Partial<CustomerAddress>,
): AddressFormGroup {
  return fb.group({
    type: fb.control<number>(seed?.type ?? AddressType.Home),
    label: fb.control(seed?.label ?? ''),
    first_name: fb.control(seed?.first_name ?? '', [Validators.required]),
    last_name: fb.control(seed?.last_name ?? '', [Validators.required]),
    phone: fb.control(seed?.phone ?? '', [Validators.required, Validators.minLength(8)]),
    address_line_1: fb.control(seed?.address_line_1 ?? seed?.address ?? '', [
      Validators.required,
      Validators.minLength(5),
    ]),
    address_line_2: fb.control(seed?.address_line_2 ?? ''),
    country_id: fb.control<number | null>(seed?.country_id ?? seed?.country?.id ?? null, [
      Validators.required,
    ]),
    state_id: fb.control<number | null>(seed?.state_id ?? seed?.state?.id ?? null),
    city_id: fb.control<number | null>(seed?.city_id ?? seed?.city?.id ?? null),
    postal_code: fb.control(seed?.postal_code ?? ''),
  });
}

/**
 * Address fields with the Area module's country → state → city cascade.
 * The parent owns the `FormGroup` (so it can map 422s onto it) and reads a
 * `CheckoutAddress` or an `AddressPayload` back through the public helpers.
 */
@Component({
  selector: 'app-address-form',
  imports: [ReactiveFormsModule, TranslatePipe, FieldErrorComponent],
  templateUrl: './address-form.component.html',
  styleUrl: './address-form.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddressFormComponent implements OnInit {
  private readonly api = inject(AccountApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly form = input.required<AddressFormGroup>();
  /** Show the type / label row (address book) or hide it (checkout). */
  readonly showLabel = input(false);

  readonly types = [
    { value: AddressType.Home, key: 'account.addressTypes.home' },
    { value: AddressType.Work, key: 'account.addressTypes.work' },
    { value: AddressType.Other, key: 'account.addressTypes.other' },
  ];
  readonly countries = signal<AreaEntry[]>([]);
  readonly states = signal<AreaEntry[]>([]);
  readonly citySearch = signal('');
  readonly cities = signal<AreaEntry[]>([]);
  readonly matchingCities = computed(() => this.cities().filter(city => city.id === this.form().controls.city_id.value || city.name.toLowerCase().includes(this.citySearch().trim().toLowerCase())));
  readonly loadingCountries = signal(true);
  readonly loadingStates = signal(false);
  readonly loadingCities = signal(false);
  readonly selectedCountry = computed(
    () => this.countries().find((c) => c.id === this.form().controls.country_id.value) ?? null,
  );

  constructor() {
    this.api
      .countries()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (countries) => {
          this.countries.set(countries);
          this.loadingCountries.set(false);
        },
        error: () => this.loadingCountries.set(false),
      });
  }

  ngOnInit(): void {
    this.wireCascade();
  }

  private wireCascade(): void {
    const controls = this.form().controls;
    controls.country_id.valueChanges
      .pipe(
        distinctUntilChanged(),
        tap(() => {
          this.states.set([]);
          this.cities.set([]);
        }),
        switchMap((countryId) => {
          if (!countryId) {
            return of([] as AreaEntry[]);
          }
          this.loadingStates.set(true);
          return this.api.states(countryId);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (states) => {
          this.states.set(states);
          this.loadingStates.set(false);
          if (!states.some((state) => state.id === controls.state_id.value)) {
            controls.state_id.setValue(null);
          }
        },
        error: () => this.loadingStates.set(false),
      });

    controls.state_id.valueChanges
      .pipe(
        distinctUntilChanged(),
        tap(() => { this.cities.set([]); this.citySearch.set(''); }),
        switchMap((stateId) => {
          if (!stateId) {
            return of([] as AreaEntry[]);
          }
          this.loadingCities.set(true);
          return this.api.cities(stateId);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (cities) => {
          this.cities.set(cities);
          this.loadingCities.set(false);
          if (!cities.some((city) => city.id === controls.city_id.value)) {
            controls.city_id.setValue(null);
          }
        },
        error: () => this.loadingCities.set(false),
      });

    // Prime the cascade for a pre-filled (edit) form.
    if (controls.country_id.value) {
      controls.country_id.updateValueAndValidity({ emitEvent: true });
    }
    if (controls.state_id.value) {
      controls.state_id.updateValueAndValidity({ emitEvent: true });
    }
  }

  /** What `POST checkout` wants: names for city/state, ISO-2 for the country. */
  toCheckoutAddress(): CheckoutAddress {
    const value = this.form().getRawValue();
    const country = this.countries().find((c) => c.id === value.country_id);
    const state = this.states().find((s) => s.id === value.state_id);
    const city = this.cities().find((c) => c.id === value.city_id);
    return {
      first_name: value.first_name.trim(),
      last_name: value.last_name.trim(),
      phone: value.phone.trim(),
      address_line_1: value.address_line_1.trim(),
      address_line_2: value.address_line_2.trim() || undefined,
      city: city?.name ?? '',
      state: state?.name ?? '',
      country: country?.code ?? '',
      postal_code: value.postal_code.trim() || undefined,
    };
  }

  /** What `me/addresses` wants: area ids + the street as one `address` string. */
  toPayload(): AddressPayload {
    const value = this.form().getRawValue();
    const line2 = value.address_line_2.trim();
    return {
      type: value.type as AddressType,
      label: value.label.trim() || null,
      first_name: value.first_name.trim(),
      last_name: value.last_name.trim(),
      phone: value.phone.trim(),
      address: line2 ? `${value.address_line_1.trim()}, ${line2}` : value.address_line_1.trim(),
      country_id: value.country_id ?? 0,
      state_id: value.state_id,
      city_id: value.city_id,
      postal_code: value.postal_code.trim() || null,
    };
  }

  isOk(name: keyof AddressFormGroup['controls']): boolean {
    const control = this.form().controls[name];
    return control.valid && (control.dirty || control.touched) && !!control.value;
  }
}
