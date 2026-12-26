import { PhotoComponent } from '@shared/components/photo/photo.component';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, Observable } from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { CatalogApi } from '@core/api/catalog.api';
import { AuthService } from '@core/auth/auth.service';
import { SessionStore } from '@core/auth/session.store';
import { CustomerSessionsComponent } from './customer-sessions.component';
import { CustomerDataExportComponent } from './customer-data-export.component';
import { CustomerAccountLinksComponent } from './customer-account-links.component';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { AppLanguage, I18nService } from '@core/i18n/i18n.service';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { ThemeService } from '@core/preferences/theme.service';
import { Currency, CustomerAddress } from '@domain/models/customer.model';
import {
  AddressFormComponent,
  AddressFormGroup,
  createAddressForm,
} from '../../../commerce-common/address-form/address-form.component';
import { FieldErrorComponent } from '../../../commerce-common/field-error.component';
import { maskPhone, passwordsMatch, touchAll } from '../../../commerce-common/form.utils';
import { addressLine } from '../../../checkout/checkout.store';
import { MarketingConsentComponent } from './marketing-consent.component';
import { IconComponent } from '@shared/icons';

/**
 * Profile & addresses: details form (`me/update` + language + local display currency),
 * dark-mode preference (`ThemeService` + `me/update-preferences`), address
 * book CRUD with the country → state → city cascade, change password and the
 * delete-account danger zone.
 */
@Component({
  selector: 'app-account-profile',
  imports: [
    CustomerSessionsComponent,
    CustomerDataExportComponent,
    CustomerAccountLinksComponent,
    PhotoComponent,
    MarketingConsentComponent,
    ReactiveFormsModule,
    TranslatePipe,
    AddressFormComponent,
    FieldErrorComponent,
    IconComponent,
  ],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(AccountApi);
  private readonly catalog = inject(CatalogApi);
  private readonly auth = inject(AuthService);
  private readonly session = inject(SessionStore);
  private readonly i18n = inject(I18nService);
  private readonly prefs = inject(PreferencesStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly addressFormRef = viewChild(AddressFormComponent);

  readonly theme = inject(ThemeService);
  readonly maskPhone = maskPhone;
  readonly addressLine = addressLine;
  readonly customer = this.session.customer;

  /* ---------- details ---------- */
  readonly details = this.fb.group({
    name: [this.customer()?.name ?? '', [Validators.required, Validators.minLength(2)]],
    language: [(this.customer()?.language ?? this.i18n.language()) as AppLanguage],
    currency_id: this.fb.control<number | null>({ value: null, disabled: true }),
  });
  readonly savingDetails = signal(false);
  readonly currencies = signal<Currency[]>([]);
  readonly currencyStatus = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly darkMode = computed(() => this.theme.theme() === 'noir');

  /* ---------- addresses ---------- */
  readonly addresses = signal<CustomerAddress[]>([]);
  readonly addressesLoading = signal(true);
  readonly editing = signal<CustomerAddress | 'new' | null>(null);
  readonly addressForm = signal<AddressFormGroup>(createAddressForm(this.fb));
  readonly savingAddress = signal(false);
  readonly busyAddress = signal<number | null>(null);

  /* ---------- password ---------- */
  readonly showPassword = signal(false);
  readonly password = this.fb.group(
    {
      current_password: ['', [Validators.required]],
      password: ['', [Validators.required, Validators.minLength(8)]],
      password_confirmation: ['', [Validators.required]],
    },
    { validators: [passwordsMatch] },
  );
  readonly savingPassword = signal(false);
  readonly contactChange = this.fb.group({
    channel: this.fb.control<'phone' | 'email'>('phone'),
    phone: ['', [Validators.required, Validators.maxLength(30)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(255)]],
    current_password: ['', [Validators.required, Validators.maxLength(128)]],
    code: ['', [Validators.pattern(/^\d{6}$/)]],
  });
  readonly contactChallenge = signal<string | null>(null);
  readonly changingContact = signal(false);

  /* ---------- delete ---------- */
  readonly confirmingDelete = signal(false);
  readonly closurePassword = signal('');
  readonly deleting = signal(false);
  readonly revokingSessions = signal(false);

  constructor() {
    this.loadAddresses();
    this.loadCurrencies();
    effect(() => {
      const selected = this.prefs.currencyId();
      const active = this.currencies().some((currency) => currency.id === selected);
      const control = this.details.controls.currency_id;
      // A footer change must not overwrite a choice still being edited.
      if (control.pristine) control.setValue(active ? selected : null, { emitEvent: false });
    });
  }

  retryCurrencies(): void {
    if (this.currencyStatus() === 'failed') this.loadCurrencies();
  }

  private loadCurrencies(): void {
    this.currencyStatus.set('loading');
    this.catalog.currencies().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (items) => {
        this.currencies.set(items);
        this.details.controls.currency_id.enable({ emitEvent: false });
        this.currencyStatus.set('ready');
      },
      error: () => this.currencyStatus.set('failed'),
    });
  }

  saveDetails(): void {
    if (this.savingDetails()) {
      return;
    }
    if (this.details.invalid) {
      touchAll(this.details);
      return;
    }
    const value = this.details.getRawValue();
    const currency = this.details.controls.currency_id;
    const changeCurrency = currency.enabled && value.currency_id !== this.prefs.currencyId();
    this.savingDetails.set(true);
    this.api
      .updateProfile({ name: value.name.trim() })
      .pipe(
        finalize(() => this.savingDetails.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (customer) => {
          if (customer) {
            this.session.setCustomer({ ...(this.customer() ?? customer), ...customer });
          }
          this.toast.show('account.profileSaved', { tone: 'success' });
          if (changeCurrency) {
            this.prefs.patch({ currencyId: value.currency_id });
          }
          if (currency.value === value.currency_id) currency.markAsPristine();
          if (value.language !== this.i18n.language()) {
            this.api
              .updateLanguage(value.language)
              .pipe(takeUntilDestroyed(this.destroyRef))
              .subscribe({
                next: () => this.i18n.use(value.language),
                error: () => this.i18n.use(value.language),
              });
          }
        },
        error: (error: unknown) => mapLaravelErrorsToForm(error, this.details),
      });
  }

  toggleDarkMode(): void {
    this.theme.toggle();
    const dark = this.theme.theme() === 'noir';
    this.api
      .updatePreferences({ dark_mode: dark })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => undefined, error: () => undefined });
  }

  onImage(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.api
      .updateImage(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (customer) => {
          if (customer) {
            this.session.setCustomer({ ...(this.customer() ?? customer), ...customer });
          }
          this.toast.show('account.photoUpdated', { tone: 'success' });
        },
        error: () => undefined,
      });
  }

  /* ---------- address book ---------- */
  startAdd(): void {
    this.addressForm.set(createAddressForm(this.fb));
    this.editing.set('new');
  }

  startEdit(address: CustomerAddress): void {
    this.addressForm.set(createAddressForm(this.fb, address));
    this.editing.set(address);
  }

  cancelEdit(): void {
    this.editing.set(null);
  }

  saveAddress(): void {
    const form = this.addressForm();
    const ref = this.addressFormRef();
    const target = this.editing();
    if (!ref || !target || this.savingAddress()) {
      return;
    }
    if (form.invalid) {
      touchAll(form);
      return;
    }
    const payload = ref.toPayload();
    const request =
      target === 'new'
        ? this.api.createAddress(payload)
        : this.api.updateAddress(target.id, payload);
    this.savingAddress.set(true);
    request
      .pipe(
        finalize(() => this.savingAddress.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.editing.set(null);
          this.toast.show('account.addressSaved', { tone: 'success' });
          this.loadAddresses();
        },
        error: (error: unknown) => {
          const unmapped = mapLaravelErrorsToForm(error, form);
          if (unmapped[0]) {
            this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
          }
        },
      });
  }

  deleteAddress(address: CustomerAddress): void {
    if (this.busyAddress() !== null) {
      return;
    }
    this.busyAddress.set(address.id);
    this.api
      .deleteAddress(address.id)
      .pipe(
        finalize(() => this.busyAddress.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.addresses.update((list) => list.filter((entry) => entry.id !== address.id));
          this.toast.show('account.addressRemoved');
        },
        error: () => undefined,
      });
  }

  setDefault(address: CustomerAddress, kind: 'shipping' | 'billing'): void {
    if (this.busyAddress() !== null) {
      return;
    }
    this.busyAddress.set(address.id);
    const request =
      kind === 'shipping'
        ? this.api.setDefaultShipping(address.id)
        : this.api.setDefaultBilling(address.id);
    request
      .pipe(
        finalize(() => this.busyAddress.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toast.show(
            kind === 'shipping' ? 'account.defaultShippingSet' : 'account.defaultBillingSet',
          );
          this.loadAddresses();
        },
        error: () => undefined,
      });
  }

  /* ---------- password ---------- */
  changePassword(): void {
    if (this.savingPassword()) {
      return;
    }
    if (this.password.invalid) {
      touchAll(this.password);
      return;
    }
    this.savingPassword.set(true);
    this.auth
      .changePassword(this.password.getRawValue())
      .pipe(
        finalize(() => this.savingPassword.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.password.reset();
          this.showPassword.set(false);
          this.toast.show('account.passwordChanged', { tone: 'success' });
        },
        error: (error: unknown) => {
          const unmapped = mapLaravelErrorsToForm(error, this.password);
          if (unmapped[0]) {
            this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
          }
        },
      });
  }

  submitContactChange(): void {
    const challenge = this.contactChallenge();
    const fields = this.contactChange.controls;
    const channel = fields.channel.value;
    if (this.changingContact() || fields.current_password.invalid
      || (challenge ? fields.code.invalid || !fields.code.value : fields[channel].invalid)) {
      touchAll(this.contactChange);
      return;
    }
    this.changingContact.set(true);
    const { current_password, code } = this.contactChange.getRawValue();
    const request: Observable<{ challenge_id: string } | void> = challenge
      ? this.api.confirmContactChange(channel, challenge, code, current_password)
      : this.api.requestContactChange(channel, fields[channel].value.trim(), current_password);
    request.pipe(finalize(() => this.changingContact.set(false)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (response) => {
        if (challenge) {
          this.contactChange.reset();
          this.session.clear();
          this.toast.show('account.contactChanged', { tone: 'success' });
          void this.router.navigate(['/auth/sign-in']);
        } else if (response && 'challenge_id' in response) {
          this.contactChallenge.set(response.challenge_id);
          fields.current_password.reset();
          this.toast.show('account.contactCodeRequested');
        }
      },
      error: (error: unknown) => {
        const unmapped = mapLaravelErrorsToForm(error, this.contactChange);
        if (unmapped[0]) {
          this.toast.show(unmapped[0], { translate: false, tone: 'danger' });
        }
      },
    });
  }

  resetContactChange(): void {
    this.contactChallenge.set(null);
    this.contactChange.reset();
  }

  /* ---------- delete account ---------- */
  deleteAccount(): void {
    if (!this.confirmingDelete()) {
      this.confirmingDelete.set(true);
      return;
    }
    if (this.deleting() || !this.closurePassword()) {
      return;
    }
    this.deleting.set(true);
    this.api
      .deleteAccount(this.closurePassword())
      .pipe(
        finalize(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.cancelClosure();
          this.session.clear();
          this.toast.show('account.accountDeleted');
          void this.router.navigate(['/']);
        },
        error: () => {
          this.closurePassword.set('');
          this.toast.show('account.accountCloseFailed', { tone: 'danger' });
        },
      });
  }

  cancelClosure(): void {
    this.confirmingDelete.set(false);
    this.closurePassword.set('');
  }

  logoutEverywhere(): void {
    if (this.revokingSessions()) return;
    this.revokingSessions.set(true);
    this.api.logoutEverywhere()
      .pipe(finalize(() => this.revokingSessions.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.session.clear();
          this.toast.show('account.signedOutEverywhere');
          void this.router.navigate(['/']);
        },
        error: () => this.toast.show('account.signOutEverywhereFailed', { tone: 'danger' }),
      });
  }

  private loadAddresses(): void {
    this.addressesLoading.set(true);
    this.api
      .addresses()
      .pipe(
        finalize(() => this.addressesLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (list) => this.addresses.set(list), error: () => undefined });
  }
}
