import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StorefrontApi } from '@core/api/storefront.api';
import { AppLanguage, I18nService } from '@core/i18n/i18n.service';
import { CmsMenuComponent } from '@layout/cms-menu/cms-menu.component';
import { CmsMetadataService } from './cms-metadata.service';
import { CmsPageComponent } from './cms-page.component';

describe('CMS storefront', () => {
  afterEach(() => {
    document.getElementById('storefront-cms-page')?.remove();
    history.replaceState({}, '', '/');
  });

  it('uses the server page once and requests a fresh translation on language switch', async () => {
    const path = '/page/about';
    history.replaceState({}, '', path);
    const bootstrap = document.createElement('script');
    bootstrap.id = 'storefront-cms-page';
    bootstrap.type = 'application/json';
    bootstrap.dataset['path'] = path;
    bootstrap.dataset['language'] = 'en';
    bootstrap.textContent = JSON.stringify({
      title: 'About',
      content: '<p>Published body</p><img src="/photo.webp" alt="Shop" width="400" height="250">',
      content_locale: 'en',
    });
    document.body.appendChild(bootstrap);

    const language = signal<AppLanguage>('en');
    const page = vi.fn(() => of({
      title: 'عن المتجر', content: '<p>نبذة عن المتجر</p>', content_locale: 'ar',
      blocks: [
        { id: 1, key: 'text', format: 'text', body: '2 < 3' },
        { id: 2, key: 'rich', format: 'markdown', rendered_html: '<p><strong>محتوى</strong></p>' },
      ],
    }));
    const params = convertToParamMap({ slug: 'about' });
    TestBed.configureTestingModule({
      imports: [CmsPageComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: StorefrontApi, useValue: { page } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(params), queryParamMap: of(convertToParamMap({})), snapshot: { paramMap: params } },
        },
        { provide: I18nService, useValue: { language } },
        { provide: CmsMetadataService, useValue: { apply: vi.fn(), clear: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(CmsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.body p')?.textContent).toBe('Published body');
    const image = root.querySelector('.body img');
    expect(image?.getAttribute('loading')).toBe('lazy');
    expect(image?.getAttribute('decoding')).toBe('async');
    expect(image?.getAttribute('width')).toBe('400');
    expect(image?.getAttribute('height')).toBe('250');
    expect(image?.getAttribute('alt')).toBe('Shop');
    expect(page).not.toHaveBeenCalled();
    expect(document.getElementById('storefront-cms-page')).toBeNull();

    language.set('ar');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(page).toHaveBeenCalledExactlyOnceWith('about');
    expect(root.querySelector('article')?.getAttribute('dir')).toBe('rtl');
    expect(root.querySelector('article')?.getAttribute('lang')).toBe('ar');
    expect(root.querySelector('.body p')?.textContent).toBe('نبذة عن المتجر');
    expect(root.querySelector('app-cms-block p.plain')?.textContent).toBe('2 < 3');
    expect(root.querySelector('app-cms-block strong')?.textContent).toBe('محتوى');
  });

  it.each([
    { content: '', firstLoading: 'eager' },
    { content: '<p>Article before the CTA</p>', firstLoading: 'lazy' },
  ])('renders the first CTA as $firstLoading when the body is "$content"', async ({ content, firstLoading }) => {
    const language = signal<AppLanguage>('en');
    const params = convertToParamMap({ slug: 'offers' });
    const page = vi.fn(() => of({
      id: 4, slug: 'offers', title: 'Offers', rendered_html: content,
      blocks: [
        { id: 1, key: 'hero', format: 'image_cta', image_url: '/hero.webp' },
        { id: 2, key: 'followup', format: 'image_cta', image_url: '/followup.webp' },
      ],
    }));
    TestBed.configureTestingModule({
      imports: [CmsPageComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: StorefrontApi, useValue: { page } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(params), queryParamMap: of(convertToParamMap({})), snapshot: { paramMap: params } },
        },
        { provide: I18nService, useValue: { language } },
        { provide: CmsMetadataService, useValue: { apply: vi.fn(), clear: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(CmsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const [first, second] = root.querySelectorAll('app-cms-block img');
    expect(first?.getAttribute('loading')).toBe(firstLoading);
    expect(first?.getAttribute('fetchpriority')).toBe(firstLoading === 'eager' ? 'high' : null);
    expect(second?.getAttribute('loading')).toBe('lazy');
    expect(second?.getAttribute('fetchpriority')).toBeNull();
  });

  it('renders typed links inside a hierarchy and keeps group labels non-clickable', async () => {
    TestBed.configureTestingModule({
      imports: [CmsMenuComponent],
      providers: [
        provideRouter([]),
        { provide: I18nService, useValue: { language: signal<AppLanguage>('ar') } },
      ],
    });
    const fixture = TestBed.createComponent(CmsMenuComponent);
    fixture.componentRef.setInput('items', [
      {
        id: 1, label: 'دليل المتجر', href: null, url: '/ignored',
        children: [
          { id: 2, label: 'فئة', href: '/shop?categoryId=9', url: null },
          { id: 3, label: 'مقال', href: 'https://external.example/article', target: '_blank' },
        ],
      },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('li > span')?.textContent).toBe('دليل المتجر');
    const internal = root.querySelector('li li a');
    expect(internal?.getAttribute('href')).toBe('/shop?categoryId=9&lang=ar');
    const external = root.querySelector<HTMLAnchorElement>('a[target="_blank"]');
    expect(external?.rel).toBe('noopener noreferrer');
    expect(root.querySelector('a[href="/ignored"]')).toBeNull();
  });
});
