import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiClient } from './api-client.service';
import { UNKNOWN_CUSTOMER_AUTH_CAPABILITIES } from './customer-auth-capabilities';
import { ReferenceApi } from './reference.api';

describe('Storefront customer auth capabilities', () => {
  const get = vi.fn();
  let api: ReferenceApi;

  beforeEach(() => {
    get.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { get } }] });
    api = TestBed.inject(ReferenceApi);
  });

  it('uses the narrow public policy and preserves explicitly absent recovery channels', () => {
    get.mockReturnValue(of({
      login_mode: 'phone',
      recovery_channels: [],
      recovery_resend_after_seconds: 0,
    }));
    const found = vi.fn();
    api.customerAuthConfig().subscribe(found);
    expect(get).toHaveBeenCalledWith('customer/auth-capabilities', expect.anything());
    expect(found).toHaveBeenCalledWith({ loginMode: 'phone', recoveryChannels: [], recoveryCooldownSeconds: 0 });
  });

  it('uses the old public config only when the new route is missing', () => {
    get.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 404 })));
    get.mockReturnValueOnce(of({
      auth_user_phone_login_enabled: { value: 0 },
      auth_user_sms_otp_enabled: { value: 0 },
      auth_user_otp_resend_cooldown_seconds: { value: '18' },
    }));
    const found = vi.fn();
    api.customerAuthConfig().subscribe(found);
    expect(get).toHaveBeenLastCalledWith('configs/web', expect.anything());
    expect(found).toHaveBeenCalledWith({
      loginMode: 'email_or_username',
      recoveryChannels: ['email'],
      recoveryCooldownSeconds: 18,
    });
  });

  it('keeps unavailable policy neutral on a service outage', () => {
    get.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
    const found = vi.fn();
    api.customerAuthConfig().subscribe(found);
    expect(get).toHaveBeenCalledTimes(1);
    expect(found).toHaveBeenCalledWith(UNKNOWN_CUSTOMER_AUTH_CAPABILITIES);
  });
});
