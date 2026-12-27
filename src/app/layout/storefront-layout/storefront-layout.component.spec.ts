import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { SessionStore } from '@core/auth/session.store';
import { SESSION_KEY, TokenStorage } from '@core/auth/token.storage';
import { authGuard } from '@core/guards/auth.guard';
import { I18nService } from '@core/i18n/i18n.service';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { ScrollService } from '@shared/effects/scroll.service';
import { PaletteService } from '../palette/palette.service';
import { StorefrontLayoutComponent } from './storefront-layout.component';

@Component({ template: 'Sample page' })
class Page {}

describe('Open storefront routes when another tab changes customers', () => {
  const credential = { token: 'first', sessionId: 'one', expiresAt: Date.now() + 600_000 };
  beforeEach(async () => {
    localStorage.removeItem(SESSION_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'auth/sign-in', component: Page },
          {
            path: '',
            component: StorefrontLayoutComponent,
            children: [
              { path: 'order-drafts/:id', component: Page, canMatch: [authGuard] },
              { path: 'checkout', component: Page },
            ],
          },
        ]),
        { provide: I18nService, useValue: {} },
        { provide: ScrollService, useValue: {} },
        { provide: StorefrontDesignPreviewService, useValue: { state: () => null } },
        { provide: StorefrontSettingsStore, useValue: { load() {}, refreshMenus() {} } },
      ],
    }).overrideComponent(StorefrontLayoutComponent, {
      set: { imports: [RouterOutlet], template: '<router-outlet />' },
    });
    await TestBed.compileComponents();
    TestBed.inject(SessionStore).setCredential(credential);
  });
  afterEach(() => localStorage.removeItem(SESSION_KEY));

  it('accepts keyboard shortcuts before the palette loads without stealing input', async () => {
    await RouterTestingHarness.create('/checkout');
    const palette = TestBed.inject(PaletteService);
    const press = (key: string, ctrlKey = false) =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, cancelable: true }));
    expect(press('k', true)).toBe(false);
    expect(palette.isOpen()).toBe(true);
    press('Escape');
    expect(palette.isOpen()).toBe(false);
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    expect(press('/')).toBe(true);
    expect(palette.isOpen()).toBe(false);
    input.remove();
    expect(press('/')).toBe(false);
    expect(palette.isOpen()).toBe(true);
  });

  it.each([
    ['logout', '/order-drafts/1', '/auth/sign-in'],
    ['switch', '/order-drafts/1', '/auth/sign-in'],
    ['renew', '/order-drafts/1', '/order-drafts/1'],
    ['logout', '/checkout', '/checkout'],
  ])('handles %s from %s', async (change, path, expected) => {
    const harness = await RouterTestingHarness.create(path);
    const storage = TestBed.inject(TokenStorage);
    if (change === 'logout') storage.clear();
    else storage.write({ ...credential, token: 'next', sessionId: change === 'switch' ? 'two' : 'one' });
    window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY }));
    harness.detectChanges();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe(expected);
    expect(storage.read()?.token).toBe(change === 'logout' ? undefined : 'next');
  });
});
