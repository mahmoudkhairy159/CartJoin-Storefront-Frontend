type SignInIdentity = 'phone' | 'email_or_username' | 'email_or_username_or_phone';
type RecoveryChannel = 'email' | 'sms';

export interface CustomerAuthCapabilities {
  loginMode: SignInIdentity | null;
  recoveryChannels: readonly RecoveryChannel[] | null;
  recoveryCooldownSeconds: number | null;
}

export const UNKNOWN_CUSTOMER_AUTH_CAPABILITIES: CustomerAuthCapabilities = {
  loginMode: null,
  recoveryChannels: null,
  recoveryCooldownSeconds: null,
};

export function customerAuthCapabilities(value: unknown): CustomerAuthCapabilities {
  if (!value || typeof value !== 'object') return UNKNOWN_CUSTOMER_AUTH_CAPABILITIES;
  const payload = value as Record<string, unknown>;
  const mode = payload['login_mode'];
  const channels = payload['recovery_channels'];
  return {
    loginMode: mode === 'phone' || mode === 'email_or_username' || mode === 'email_or_username_or_phone'
      ? mode
      : null,
    recoveryChannels: Array.isArray(channels)
      ? channels.filter((channel): channel is RecoveryChannel => channel === 'email' || channel === 'sms')
      : null,
    recoveryCooldownSeconds: cooldownSeconds(payload['recovery_resend_after_seconds']),
  };
}

export function legacyCustomerAuthCapabilities(
  config: Record<string, { value: number | string }> | undefined,
): CustomerAuthCapabilities {
  const enabled = (key: string) => {
    const value = config?.[key]?.value;
    if (value === '1' || value === 1) return true;
    if (value === '0' || value === 0) return false;
    return null;
  };
  const phone = enabled('auth_user_phone_login_enabled');
  const dual = enabled('auth_user_dual_login_enabled');
  const sms = enabled('auth_user_sms_otp_enabled');
  return {
    loginMode: phone === false ? 'email_or_username'
      : phone === true && dual === false ? 'phone'
      : phone === true && dual === true ? 'email_or_username_or_phone'
      : null,
    recoveryChannels: sms === null ? null : sms ? ['email', 'sms'] : ['email'],
    recoveryCooldownSeconds: cooldownSeconds(config?.['auth_user_otp_resend_cooldown_seconds']?.value),
  };
}

function cooldownSeconds(value: unknown): number | null {
  const seconds = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof seconds === 'number' && Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : null;
}
