import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Banner } from '@domain/models/storefront.model';
import { StorefrontBannerComponent } from './storefront-banner.component';

describe('Storefront banner', () => {
  function render(banner: Partial<Banner>): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideTranslateService({ lang: 'en' })] });
    const fixture = TestBed.createComponent(StorefrontBannerComponent);
    fixture.componentRef.setInput('banner', {
      id: 1,
      placement: 'homepage_hero',
      title: 'تشكيلة الموسم',
      ...banner,
    });
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('renders localized responsive artwork and safely opens the configured external destination', () => {
    const banner = render({
      image_url: 'https://cdn.example.com/banner.webp',
      mobile_image_url: 'https://cdn.example.com/banner-mobile.webp',
      alt_text: 'منتجات تشكيلة الموسم',
      link_url: 'https://partner.example.com/collection',
      link_target: '_blank',
    });

    expect(banner.querySelector('img')?.alt).toBe('منتجات تشكيلة الموسم');
    expect(banner.querySelector('img')?.getAttribute('src')).toBe(
      'https://cdn.example.com/banner.webp',
    );
    expect(banner.querySelector('source')?.getAttribute('srcset')).toBe(
      'https://cdn.example.com/banner-mobile.webp',
    );
    expect(banner.querySelector('a')?.getAttribute('href')).toBe(
      'https://partner.example.com/collection',
    );
    expect(banner.querySelector('a')?.target).toBe('_blank');
    expect(banner.querySelector('a')?.rel).toBe('noopener noreferrer');
  });

  it('renders a clickable same-store banner without artwork', () => {
    const banner = render({ link_url: '/shop?categoryId=5' });

    expect(banner.querySelector('img')).toBeNull();
    expect(banner.querySelector('a')?.getAttribute('href')).toBe('/shop?categoryId=5');
    expect(banner.querySelector('h2')?.textContent).toBe('تشكيلة الموسم');
    expect(banner.querySelector('.banner')?.classList).toContain('banner-text-only');
  });

  it('renders the call to action as a button with a reading-direction arrow', () => {
    const banner = render({
      link_url: '/shop',
      subtitle: 'Lead',
      image_url: 'https://cdn.example.com/banner.webp',
    });

    const cta = banner.querySelector('.banner-cta');
    expect(cta?.classList).toContain('btn');
    expect(cta?.querySelector('app-icon')?.classList).toContain('icon-directional');
    expect(banner.querySelector('.banner')?.classList).not.toContain('banner-text-only');
    expect(banner.querySelector('.banner-body + .banner-media img')).not.toBeNull();
  });

  it('uses independently sized candidates for desktop and mobile artwork', () => {
    const desktop = 'https://cdn.example.com/banner-1600.webp';
    const mobile = 'https://cdn.example.com/banner-mobile-320.webp';
    const banner = render({
      image_url: 'https://cdn.example.com/banner.webp',
      mobile_image_url: 'https://cdn.example.com/banner-mobile.webp',
      image_variants: [{ width: 1600, url: desktop }],
      mobile_image_variants: [{ width: 320, url: mobile }],
    });

    expect(banner.querySelector('source')?.getAttribute('media')).toBe('(max-width: 767.98px)');
    expect(banner.querySelector('source')?.getAttribute('srcset')).toBe(`${mobile} 320w`);
    expect(banner.querySelector('img')?.getAttribute('srcset')).toBe(`${desktop} 1600w`);
    expect(banner.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.com/banner.webp');
  });

  it.each(['javascript:alert(1)', '//other.example.com/offer'])(
    'omits an unsupported destination while keeping the content visible (%s)',
    (link_url) => {
      const banner = render({ link_url });

      expect(banner.querySelector('a')).toBeNull();
      expect(banner.textContent).toContain('تشكيلة الموسم');
    },
  );
});
