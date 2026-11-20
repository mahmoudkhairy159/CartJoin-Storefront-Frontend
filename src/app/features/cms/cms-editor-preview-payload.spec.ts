import { describe, expect, it } from 'vitest';

import { editorialMarkdown } from './cms-editor-preview-markdown';
import { parseCmsEditorPreview } from './cms-editor-preview-payload';
import { cmsEditorOrigin } from './cms-editor-preview.service';

describe('CMS editor iframe payload', () => {
  it('rejects unsupported origins, kinds and oversized page HTML', () => {
    expect(cmsEditorOrigin('http://localhost:4400', new URL('http://shop.localhost'))).toBe('http://localhost:4400');
    expect(cmsEditorOrigin('http://localhost:4400', new URL('https://tenant.example'))).toBeNull();
    expect(cmsEditorOrigin('https://evil.example', new URL('https://tenant.example'))).toBeNull();
    expect(parseCmsEditorPreview({ kind: 'pages', locale: 'en', html: 'x'.repeat(150_001) })).toBeNull();
    expect(parseCmsEditorPreview({ kind: 'pages', locale: 'fr', html: 'Bonjour' })).toBeNull();
  });

  it('reuses the storefront block DTO and escapes raw Markdown HTML', () => {
    const payload = parseCmsEditorPreview({
      kind: 'content-blocks',
      locale: 'en',
      block: { key: 'intro', format: 'markdown', body: '**Strong**\n\n<iframe>embedded</iframe>' },
    });
    expect(payload?.kind).toBe('content-blocks');
    if (payload?.kind !== 'content-blocks') return;
    const result = editorialMarkdown(payload.block).rendered_html;
    expect(result).toContain('<strong>Strong</strong>');
    expect(result).not.toContain('<iframe>');
  });

  it('preserves explicit unavailable links and groups flat ordered menu items', () => {
    const payload = parseCmsEditorPreview({
      kind: 'navigation-menus', locale: 'ar', location: 'mobile',
      menu: {
        items: [
          { id: 1, label: 'دليل المتجر', href: null },
          { id: 2, label: 'تسوق', parent_id: 1, href: '/shop?categoryId=3' },
          { id: 3, label: 'Unavailable', parent_id: 1, href: null, url: '/unavailable' },
        ],
      },
    });
    expect(payload?.kind).toBe('navigation-menus');
    if (payload?.kind !== 'navigation-menus') return;
    expect(payload.menu.tree?.[0]?.children?.map((item) => item.href)).toEqual([
      '/shop?categoryId=3', null,
    ]);
  });
});
