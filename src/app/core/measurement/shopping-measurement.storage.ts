import { Injectable } from '@angular/core';
import {
  MeasurementPolicy,
  StoredMeasurement,
  PendingMeasurementStop,
  capability,
} from './shopping-measurement.model';
/** Separate tenant/version keys; never reads legacy cookieConsent or X-Session-Id. */
@Injectable({ providedIn: 'root' })
export class ShoppingMeasurementStorage {
  private readonly choices = new Map<string, 'allowed' | 'off'>();
  private readonly tokens = new Map<string, StoredMeasurement>();
  key(p: Pick<MeasurementPolicy, 'scope_key' | 'notice_version'>) {
    return 'cartjoin.measurement.' + p.scope_key + '.v' + p.notice_version;
  }
  choice(p: MeasurementPolicy): 'allowed' | 'off' {
    const key = this.key(p);
    try {
      const v = localStorage.getItem(key + '.choice');
      if (v === 'allowed' || v === 'off') {
        this.choices.set(key, v);
        return v;
      }
    } catch {}
    return this.choices.get(key) ?? 'off';
  }
  choose(p: MeasurementPolicy, value: 'allowed' | 'off') {
    const key = this.key(p);
    this.choices.set(key, value);
    try {
      localStorage.setItem(key + '.choice', value);
    } catch {}
  }
  read(p: MeasurementPolicy): StoredMeasurement | null {
    const key = this.key(p);
    let v: StoredMeasurement | undefined;
    try {
      v = JSON.parse(sessionStorage.getItem(key + '.capability') ?? 'null') ?? undefined;
    } catch {}
    v ??= this.tokens.get(key);
    return v &&
      capability(v.token) &&
      v.scope_key === p.scope_key &&
      v.notice_version === p.notice_version &&
      Number.isFinite(Date.parse(v.expires_at)) &&
      Date.parse(v.expires_at) > Date.now()
      ? v
      : null;
  }
  save(p: MeasurementPolicy, v: StoredMeasurement) {
    const key = this.key(p);
    this.tokens.set(key, v);
    try {
      sessionStorage.setItem(key + '.capability', JSON.stringify(v));
    } catch {}
  }
  clear(p: MeasurementPolicy) {
    const key = this.key(p);
    this.tokens.delete(key);
    try {
      sessionStorage.removeItem(key + '.capability');
    } catch {}
  }

  private readonly stops = new Map<string, PendingMeasurementStop>();
  private stopKey(stop: PendingMeasurementStop) {
    return this.key(stop) + '.pending-stop.' + stop.token;
  }
  queueStop(value: StoredMeasurement) {
    const stop: PendingMeasurementStop = {
      admitted_at: value.admitted_at,
      token: value.token,
      scope_key: value.scope_key,
      notice_version: value.notice_version,
      expires_at: value.expires_at,
    };
    const key = this.stopKey(stop);
    this.stops.set(key, stop);
    let persisted = false;
    try {
      localStorage.setItem(key, JSON.stringify(stop));
      persisted = true;
    } catch {}
    try {
      sessionStorage.setItem(key, JSON.stringify(stop));
      persisted = true;
    } catch {}
    return persisted;
  }
  pendingStops(scope: string): PendingMeasurementStop[] {
    const prefix = 'cartjoin.measurement.' + scope + '.v';
    const keys = new Set([...this.stops.keys()].filter((k) => k.startsWith(prefix)));
    for (const storage of this.availableStorage()) {
      try {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key?.startsWith(prefix) && key.includes('.pending-stop.')) keys.add(key);
        }
      } catch {}
    }
    const result: PendingMeasurementStop[] = [];
    for (const key of keys) {
      let value = this.stops.get(key);
      for (const storage of this.availableStorage()) {
        try {
          const raw = JSON.parse(storage.getItem(key) ?? 'null');
          if (raw) value = raw;
        } catch {}
      }
      if (
        value &&
        capability(value.token) &&
        value.scope_key === scope &&
        this.stopKey(value) === key &&
        Number.isSafeInteger(value.notice_version) &&
        value.notice_version > 0 &&
        Number.isFinite(Date.parse(value.expires_at)) &&
        Date.parse(value.expires_at) > Date.now() &&
        Number.isFinite(Date.parse(value.admitted_at)) &&
        Date.parse(value.expires_at) - Date.parse(value.admitted_at) === 86400000
      ) {
        this.stops.set(key, value);
        result.push({
          admitted_at: value.admitted_at,
          token: value.token,
          scope_key: value.scope_key,
          notice_version: value.notice_version,
          expires_at: value.expires_at,
        });
      } else {
        this.stops.delete(key);
        for (const storage of this.availableStorage())
          try {
            storage.removeItem(key);
          } catch {}
      }
    }
    return result;
  }
  private availableStorage(): Storage[] {
    const result: Storage[] = [];
    try {
      result.push(localStorage);
    } catch {}
    try {
      result.push(sessionStorage);
    } catch {}
    return result;
  }
  forgetStop(stop: PendingMeasurementStop) {
    const key = this.stopKey(stop);
    this.stops.delete(key);
    for (const storage of this.availableStorage())
      try {
        storage.removeItem(key);
      } catch {}
  }
}
