import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,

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
import { distinctUntilChanged } from 'rxjs';

import { AreaSelectComponent } from './area-select.component';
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
  imports: [ReactiveFormsModule, TranslatePipe, FieldErrorComponent, AreaSelectComponent],
  templateUrl: './address-form.component.html',
  styleUrl: './address-form.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddressFormComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  readonly form = input.required<AddressFormGroup>();
  /** Show the type / label row (address book) or hide it (checkout). */
  readonly showLabel = input(false);

  readonly types = [
    { value: AddressType.Home, key: 'account.addressTypes.home' },
    { value: AddressType.Work, key: 'account.addressTypes.work' },
    { value: AddressType.Other, key: 'account.addressTypes.other' },
  ];
  readonly countryId = signal<number | null>(null);
  readonly stateId = signal<number | null>(null);
  readonly selectedCountry = signal<AreaEntry | null>(null);
  readonly selectedState = signal<AreaEntry | null>(null);
  readonly selectedCity = signal<AreaEntry | null>(null);

  ngOnInit(): void {
    const controls = this.form().controls;
    this.countryId.set(controls.country_id.value);
    this.stateId.set(controls.state_id.value);

    controls.country_id.valueChanges.pipe(
      distinctUntilChanged(), takeUntilDestroyed(this.destroyRef),
    ).subscribe((id) => {
      const changed = this.countryId() !== id;
      this.countryId.set(id);
      if (changed && controls.country_id.dirty) {
        controls.state_id.setValue(null);
        controls.city_id.setValue(null);
      }
    });

    controls.state_id.valueChanges.pipe(
      distinctUntilChanged(), takeUntilDestroyed(this.destroyRef),
    ).subscribe((id) => {
      const changed = this.stateId() !== id;
      this.stateId.set(id);
      if (changed && controls.state_id.dirty) {
        controls.city_id.setValue(null);
      }
    });
  }

  /** What `POST checkout` wants: names for city/state, ISO-2 for the country. */
  toCheckoutAddress(): CheckoutAddress {
    const value = this.form().getRawValue();
    const country = this.selectedCountry()?.id === value.country_id ? this.selectedCountry() : null;
    const state = this.selectedState()?.id === value.state_id ? this.selectedState() : null;
    const city = this.selectedCity()?.id === value.city_id ? this.selectedCity() : null;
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
