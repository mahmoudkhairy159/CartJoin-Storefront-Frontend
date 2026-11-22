import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { environment } from '@env/environment';
import { StorefrontDesignPreviewService } from './storefront-design-preview.service';
import { StorefrontSettingsStore } from './storefront-settings.store';

describe('StorefrontDesignPreviewService', () => {
  const nonce = '166b1253-c1a2-4a80-933a-537ca96d82c0';
  const origin = environment.designPreviewOrigins[0] ?? 'http://localhost:4200';
  const tenantKey = 'tenant-1';
  const openerDescriptor = Object.getOwnPropertyDescriptor(window, 'opener');

  afterEach(() => {
    if (openerDescriptor) {
      Object.defineProperty(window, 'opener', openerDescriptor);
    } else {
      Reflect.deleteProperty(window, 'opener');
    }
    history.replaceState(null, '', '/');
  });

  it('keeps the private homepage unavailable to other origins, nonces and tenants', () => {
    const params = new URLSearchParams({ designPreview: nonce, previewOrigin: origin, previewArea: 'home' });
    history.replaceState(null, '', `/?${params}`);
    const opener = { postMessage: vi.fn() };
    Object.defineProperty(window, 'opener', { configurable: true, value: opener });
    const settings = { settingsLoaded: signal(true), previewTenantKey: signal(tenantKey), previewHome: vi.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: StorefrontSettingsStore, useValue: settings }] });
    const preview = TestBed.inject(StorefrontDesignPreviewService);
    TestBed.tick();
    expect(preview.state()).toBe('pending');
    expect(opener.postMessage).toHaveBeenCalledWith({ type: 'cartjoin:design-preview:ready', nonce, tenantKey }, origin);

    const home = { uses_custom_layout: false, sections: [] };
    const apply = { type: 'cartjoin:design-preview:apply', tenantKey, nonce, home };
    function dispatch(data: typeof apply, senderOrigin = origin) {
      const event = new MessageEvent('message', { data, origin: senderOrigin });
      Object.defineProperty(event, 'source', { value: opener });
      window.dispatchEvent(event);
    }

    dispatch(apply, 'https://other.example');
    dispatch({ ...apply, nonce: 'other' });
    dispatch({ ...apply, tenantKey: 'tenant-2' });
    expect(settings.previewHome).not.toHaveBeenCalled();

    dispatch(apply);
    expect(settings.previewHome).toHaveBeenCalledExactlyOnceWith(home);
    expect(preview.state()).toBe('applied');
    expect(opener.postMessage).toHaveBeenLastCalledWith({ type: 'cartjoin:design-preview:applied', nonce, tenantKey }, origin);
  });
});
