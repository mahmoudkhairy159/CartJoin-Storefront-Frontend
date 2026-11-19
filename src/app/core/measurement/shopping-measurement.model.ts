export interface MeasurementPolicy {
  scope_key: string;
  enabled: boolean;
  notice_version: number;
  notice: { en: string; ar: string };
  journey_seconds: 86400;
}
export interface MeasurementAdmission {
  token: string;
  admitted_at: string;
  expires_at: string;
  policy: MeasurementPolicy;
  choice: 'allowed';
}
export interface MeasurementCurrent {
  choice: 'allowed' | 'off';
  status: 'active' | 'expired' | 'revoked' | 'policy_changed' | 'context_changed' | 'missing';
  admitted_at?: string;
  expires_at?: string;
  policy: MeasurementPolicy;
}
export interface StoredMeasurement {
  token: string;
  admitted_at: string;
  expires_at: string;
  scope_key: string;
  notice_version: number;
  context: string;
  pending_claim?: boolean;
}
export const capability = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export function policy(v: unknown): MeasurementPolicy {
  const p = v as MeasurementPolicy;
  if (
    !p ||
    !capability(p.scope_key) ||
    typeof p.enabled !== 'boolean' ||
    !Number.isSafeInteger(p.notice_version) ||
    p.notice_version < 1 ||
    p.journey_seconds !== 86400 ||
    typeof p.notice?.en !== 'string' ||
    typeof p.notice?.ar !== 'string'
  )
    throw Error('Unsupported measurement policy');
  return {
    scope_key: p.scope_key,
    enabled: p.enabled,
    notice_version: p.notice_version,
    notice: { en: p.notice.en, ar: p.notice.ar },
    journey_seconds: 86400,
  };
}
export function admission(v: unknown): MeasurementAdmission {
  const r = v as MeasurementAdmission;
  const p = policy(r?.policy);
  if (
    !r ||
    !capability(r.token) ||
    r.choice !== 'allowed' ||
    !Number.isFinite(Date.parse(r.admitted_at)) ||
    !Number.isFinite(Date.parse(r.expires_at)) ||
    Date.parse(r.expires_at) <= Date.now() ||
    Date.parse(r.expires_at) - Date.parse(r.admitted_at) !== 86400000
  )
    throw Error('Unsupported measurement admission');
  return {
    token: r.token,
    admitted_at: r.admitted_at,
    expires_at: r.expires_at,
    policy: p,
    choice: 'allowed',
  };
}

export interface PendingMeasurementStop {
  admitted_at: string;
  token: string;
  scope_key: string;
  notice_version: number;
  expires_at: string;
}
