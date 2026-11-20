import sanitizeHtml from 'sanitize-html';

const imageLoading = { loading: 'lazy', decoding: 'async' };
const imageLoadingMarkup = Object.entries(imageLoading).map(([name, value]) => ' ' + name + '="' + value + '"').join('');
const editorialClasses = ['ql-align-center', 'ql-align-right', 'ql-align-justify', 'ql-direction-rtl'];

const editorialMarkup = {
  allowedTags: [
    'a', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'div', 'dl', 'dt', 'em', 'figure',
    'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'li', 'ol', 'p', 'pre',
    's', 'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul',
  ],
  allowedAttributes: {
    a: ['href', 'rel', 'target', 'title'],
    img: ['alt', 'decoding', 'height', 'loading', 'src', 'width'],
    ol: ['start'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan', 'scope'],
    '*': ['dir', 'lang', 'class'],
  },
  allowedClasses: {
    '*': editorialClasses,
    img: [...editorialClasses, 'cms-editorial-image'],
  },
  nonTextTags: ['applet', 'embed', 'iframe', 'math', 'noscript', 'object', 'script', 'style', 'svg', 'template', 'textarea'],
  allowedSchemes: ['https', 'http', 'mailto'],
  allowedSchemesByTag: { img: ['https', 'http'] },
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attributes) => ({
      tagName,
      attribs: attributes.target === '_blank' ? { ...attributes, rel: 'noopener noreferrer' } : attributes,
    }),
    img: (tagName, attributes) => ({
      tagName,
      attribs: {
        ...attributes,
        ...imageLoading,
        class: [attributes.class, 'cms-editorial-image'].filter(Boolean).join(' '),
      },
    }),
  },
};

export const htmlEscape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function safeUrl(value, base, sameOrigin = false) {
  if (typeof value !== 'string' || !value || /[\u0000-\u001f\u007f\\]/u.test(value)) return null;
  try {
    const url = new URL(value, base);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password &&
      (!sameOrigin || url.origin === base.origin) ? url.href : null;
  } catch {
    return null;
  }
}

export function cmsPageUrl(value, base) {
  const href = safeUrl(value, base, true);
  if (!href) return null;
  const url = new URL(href);
  return /^\/page\/[^/]+\/?$/u.test(url.pathname) ? url : null;
}

function sanitizeContent(value) {
  return typeof value === 'string' ? sanitizeHtml(value, editorialMarkup) : '';
}

function prepareBlock(block, base, language) {
  const format = block.format ?? ({ 1: 'html', 3: 'markdown', 4: 'image_cta', 5: 'product_list' }[block.type] ?? 'text');
  const products = format === 'product_list' ? (block.products ?? []).slice(0, 12).flatMap((product) => {
    const href = safeUrl(product.href, base, true);
    if (!href) return [];
    const url = new URL(href);
    if (!/^\/product\/[^/]+\/?$/u.test(url.pathname)) return [];
    if (language === 'ar') url.searchParams.set('lang', language);
    return [{ ...product, href: url.href, image_url: safeUrl(product.image_url, base) }];
  }) : undefined;
  return {
    ...block,
    format,
    image_url: safeUrl(block.image_url, base),
    link_url: format === 'image_cta' ? safeUrl(block.link_url, base) : null,
    rendered_html: format === 'html' || format === 'markdown' ? sanitizeContent(block.rendered_html) : null,
    products,
  };
}

function renderBlock(block) {
  const heading = block.title ? '<h2>' + htmlEscape(block.title) + '</h2>' : '';
  const body = block.rendered_html ||
    (block.body || (!block.title && block.content)
      ? '<p>' + htmlEscape(block.body ?? block.content) + '</p>'
      : '');
  const image = block.image_url
    ? '<img class="cms-editorial-image" src="' + htmlEscape(block.image_url) + '" alt="' +
      htmlEscape(block.image_alt) + '"' + imageLoadingMarkup + '>'
    : '';
  const action = block.link_url && block.cta_label
    ? '<a href="' + htmlEscape(block.link_url) + '" rel="noopener noreferrer">' + htmlEscape(block.cta_label) + '</a>'
    : '';
  const products = block.products?.map((product) =>
    '<li><a href="' + htmlEscape(product.href) + '">' +
    (product.image_url
      ? '<img class="cms-editorial-image" src="' + htmlEscape(product.image_url) + '" alt=""' + imageLoadingMarkup + '>'
      : '') +
    htmlEscape(product.title) + '</a></li>'
  ).join('');
  const locale = block.content_locale;
  const language = locale === 'ar' ? ' lang="ar" dir="rtl"' : locale === 'en' ? ' lang="en" dir="ltr"' : '';
  return '<section' + language + '>' + image + heading + body + action +
    (products ? '<ul>' + products + '</ul>' : '') + '</section>';
}

function renderMedia(media, base) {
  const src = safeUrl(media.url, base);
  if (!src || !/^image\/(avif|webp|png|jpeg|gif)$/iu.test(media.mime_type ?? '')) return '';
  const srcset = (media.variants ?? []).flatMap((variant) => {
    const url = safeUrl(variant.url, base);
    return url && !url.includes(',') && Number.isSafeInteger(variant.width) && variant.width > 0
      ? [url + ' ' + variant.width + 'w'] : [];
  }).join(', ');
  const dimensions = ['width', 'height'].map((key) =>
    Number.isSafeInteger(media[key]) && media[key] > 0 ? ' ' + key + '="' + media[key] + '"' : ''
  ).join('');
  return '<img class="cms-editorial-image" src="' + htmlEscape(src) + '" alt="' + htmlEscape(media.alt_text) + '"' + dimensions +
    (srcset ? ' srcset="' + htmlEscape(srcset) + '" sizes="(max-width: 820px) 100vw, 820px"' : '') +
    imageLoadingMarkup + '>';
}

export function renderCmsPage(page, base, requestedLanguage, preview, design) {
  const lang = page.content_locale === 'en' || page.content_locale === 'ar'
    ? page.content_locale : requestedLanguage;
  const blocks = (page.blocks ?? []).map((block) => prepareBlock(block, base, requestedLanguage));
  const html = sanitizeContent(page.rendered_html ?? page.content);
  const previewLabel = requestedLanguage === 'ar' ? 'معاينة خاصة' : 'Private preview';
  const previewNotice = preview ? '<p>' + previewLabel + '</p>' : '';
  const seo = { ...page.seo };
  seo.og_image = safeUrl(seo.og_image, base) || safeUrl(design?.chrome?.share_image_url, base);
  return {
    markup: '<article lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '">' +
      previewNotice + '<h1>' + htmlEscape(page.title) + '</h1><div>' + html + '</div>' +
      (page.media ?? []).map((item) => renderMedia(item, base)).join('') +
      blocks.map(renderBlock).join('') + '</article>',
    payload: { ...page, content: undefined, seo, rendered_html: html, blocks },
  };
}

export function cmsBootstrap(payload, path, language) {
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return '<script id="storefront-cms-page" type="application/json" data-path="' +
    htmlEscape(path) + '" data-language="' + language + '">' + json + '</script>';
}
