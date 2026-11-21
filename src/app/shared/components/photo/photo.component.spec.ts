import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { LightboxService } from '../lightbox/lightbox.service';
import { PhotoComponent } from './photo.component';

describe('Photo preview', () => {
  it('opens the full image without activating its parent and falls back when the image fails', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    const fixture = TestBed.createComponent(PhotoComponent);
    fixture.componentRef.setInput('src', '/media/product.webp');
    fixture.componentRef.setInput('alt', 'Ceramic bowl');
    fixture.componentRef.setInput('preview', true);
    fixture.detectChanges();

    const parentClick = vi.fn();
    const host: HTMLElement = fixture.nativeElement;
    host.addEventListener('click', parentClick);
    host.querySelector<HTMLButtonElement>('button')!.click();

    const lightbox = TestBed.inject(LightboxService);
    expect(lightbox.url()).toBe('/media/product.webp');
    expect(lightbox.alt()).toBe('Ceramic bowl');
    expect(parentClick).not.toHaveBeenCalled();

    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelector('.media-fallback')?.getAttribute('aria-label')).toBe('Ceramic bowl');
  });
});
