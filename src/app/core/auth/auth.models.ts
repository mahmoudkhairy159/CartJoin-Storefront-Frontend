import { Customer } from '@domain/models/customer.model';

export interface LoginPayload {
  identity: string;
  password: string;
}

export interface SocialLoginPayload {
  provider: 'google' | 'apple' | 'facebook';
  token: string;
}

/** `POST auth/login` → `{ token, expires_in, user }` (JWT via php-open-source-saver). */
export interface AuthTokenResponse {
  token?: string;
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  expires_in_minutes?: number;
  refresh_expires_in_minutes?: number;
  user?: Customer;
}

export interface SessionCredential {
  sessionId?: string;
  refreshableUntil?: number;
  token: string;
  expiresAt: number;
}

export interface ForgotPasswordPayload {
  identity: string;
}

export interface VerifyCodePayload {
  identity: string;
  code: string;
}

export interface ResetPasswordPayload extends VerifyCodePayload {
  password: string;
  password_confirmation: string;
}

export interface ChangePasswordPayload {
  current_password: string;
  password: string;
  password_confirmation: string;
}
