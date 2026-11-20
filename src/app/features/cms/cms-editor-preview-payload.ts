import {
  CmsPage,
  ContentBlock,
  NavigationLocation,
  NavigationMenu,
  NavigationMenuItem,
} from '@domain/models/storefront.model';

type Locale = 'en' | 'ar';
export type CmsEditorPreviewPayload =
  | { kind: 'pages'; locale: Locale; page: CmsPage }
  | { kind: 'content-blocks'; locale: Locale; block: ContentBlock }
  | { kind: 'navigation-menus'; locale: Locale; location: NavigationLocation; menu: NavigationMenu };

type Input = Record<string, unknown>;
const record = (value: unknown): Input | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Input : null;
const source = (value: unknown, limit: number) =>
  typeof value === 'string' && value.length <= limit ? value : null;
const integer = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
const language = (value: unknown): Locale | null => value === 'ar' || value === 'en' ? value : null;
const list = (value: unknown, maximum: number): unknown[] =>
  Array.isArray(value) ? value.slice(0, maximum) : [];

export function parseCmsEditorPreview(value: unknown): CmsEditorPreviewPayload | null {
  const raw = record(value);
  if (!raw || (raw['locale'] !== 'en' && raw['locale'] !== 'ar')) return null;
  const locale = raw['locale'];
  switch (raw['kind']) {
    case 'pages':
      if (raw['html'] != null && source(raw['html'], 150_000) === null) return null;
      return {
        kind: 'pages', locale,
        page: {
          id: 0,
          slug: '',
          title: source(raw['title'], 255) ?? '',
          rendered_html: source(raw['html'], 150_000),
          content_locale: language(raw['content_locale']) ?? locale,
          blocks: list(raw['blocks'], 40).flatMap((item) => parseBlock(item) ?? []),
          media: list(raw['media'], 30).flatMap((value) => {
            const item = record(value);
            const id = integer(item?.['id']);
            const url = source(item?.['url'], 8192);
            if (!id || !url) return [];
            const variants = list(item?.['variants'], 4).flatMap((variant) => {
              const entry = record(variant);
              const width = integer(entry?.['width']);
              const src = source(entry?.['url'], 8192);
              return width && src ? [{ width, url: src }] : [];
            });
            return [{ id, url, variants, mime_type: source(item?.['mime_type'], 50),
              alt_text: source(item?.['alt_text'], 255),
              width: integer(item?.['width']), height: integer(item?.['height']) }];
          }),
        },
      };
    case 'content-blocks': {
      const block = parseBlock(raw['block']);
      return block ? { kind: 'content-blocks', locale, block } : null;
    }
    case 'navigation-menus': {
      const location = raw['location'];
      const menu = record(raw['menu']);
      if (!menu || (location !== 'header' && location !== 'footer' && location !== 'mobile')) {
        return null;
      }
      const tree = parseMenu(menu);
      return { kind: 'navigation-menus', locale, location, menu: { location, tree, items: tree } };
    }
    default:
      return null;
  }
}

function parseBlock(raw: unknown): ContentBlock | null {
  const b = record(raw);
  if (!b) return null;
  const formats = { html: 1, text: 2, markdown: 3, image_cta: 4, product_list: 5 } as const;
  const requested = source(b['format'], 20);
  const format = (requested && Object.hasOwn(formats, requested) ? requested :
    Object.keys(formats).find((key) => formats[key as keyof typeof formats] === b['type'])
  ) as ContentBlock['format'];
  const content = source(b['content'], 32_000);
  const body = source(b['body'], 32_000) ?? content;
  const products = list(b['products'], 12).flatMap((value) => {
    const product = record(value);
    const id = integer(product?.['id']);
    const slug = source(product?.['slug'], 255);
    const href = source(product?.['href'], 255);
    const title = source(product?.['title'], 255);
    return id && slug && href && title
      ? [{ id, slug, href, title, image_url: source(product?.['image_url'], 2048) }] : [];
  });
  return {
    id: integer(b['id']) ?? undefined,
    key: source(b['key'], 255) ?? '',
    type: format ? formats[format] : undefined,
    format,
    content_locale: language(b['content_locale']),
    title: source(b['title'], 255),
    content,
    body,
    rendered_html: source(b['rendered_html'], 64_000) ?? (format === 'html' ? body : null),
    image_url: source(b['image_url'], 2048),
    image_alt: source(b['image_alt'], 255),
    link_url: source(b['link_url'], 2048),
    cta_label: source(b['cta_label'], 255),
    products,
  };
}

function parseMenu(menu: Input): NavigationMenuItem[] {
  let count = 0;
  function item(row: Input): NavigationMenuItem {
    const id = integer(row['id']) ?? count;
    const label = source(row['label'], 255) ?? '';
    const type = row['link_type'] ?? row['entity_type'];
    const destination = source(row['link_target'], 255);
    const entityId = integer(row['entity_id']);
    const derived = type === 2 && entityId ? '/shop?categoryId=' + entityId
      : type === 1 && destination ? '/page/' + encodeURIComponent(destination)
      : type === 5 && destination ? '/product/' + encodeURIComponent(destination)
      : source(row['url'], 255);
    return {
      id, label,
      label_locale: language(row['label_locale']),
      href: row['href'] === undefined ? derived : source(row['href'], 2048),
      target: row['target'] === '_blank' ? '_blank' : '_self',
      children: [],
    };
  }
  function nested(values: unknown, depth = 1): NavigationMenuItem[] {
    if (depth > 3) return [];
    const results: NavigationMenuItem[] = [];
    for (const value of list(values, 60)) {
      const row = record(value);
      if (!row || row['is_active'] === 0) continue;
      if (++count > 60) break;
      results.push({ ...item(row), children: nested(row['children'], depth + 1) });
    }
    return results;
  }
  if (Array.isArray(menu['tree'])) return nested(menu['tree']);
  const rows = list(menu['items'], 60).flatMap<Input>((value) => {
    const row = record(value);
    return row && row['is_active'] !== 0 ? [{ ...row, id: integer(row['id']) ?? ++count }] : [];
  });
  const byParent = new Map<number, Input[]>();
  for (const row of rows) {
    const parent = integer(row['parent_id']) ?? 0;
    const children = byParent.get(parent) ?? [];
    children.push(row);
    byParent.set(parent, children);
  }
  function branch(parent: number, depth = 1): NavigationMenuItem[] {
    if (depth > 3) return [];
    return (byParent.get(parent) ?? []).map((row) => ({
      ...item(row), children: branch(row['id'] as number, depth + 1),
    }));
  }
  return branch(0);
}
