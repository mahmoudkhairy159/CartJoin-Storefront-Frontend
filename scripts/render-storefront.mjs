import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const htmlEscape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const plain = (value) => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

function safeUrl(value, base, sameOrigin = false) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return ['https:', 'http:'].includes(url.protocol) && (!sameOrigin || url.origin === base.origin)
      ? url.href : null;
  } catch {
    return null;
  }
}

function bannerMarkup(banner, base, headingTag) {
  const title = String(banner.title ?? '').trim();
  if (!title) return '';

  const destination = (banner.link_url ?? banner.url ?? '').trim();
  const url = !/[\s\\]/u.test(destination) && /^(?:\/(?!\/)|https?:\/\/)/iu.test(destination)
    ? safeUrl(destination, base)
    : null;
  const link = url ? new URL(url) : null;
  const label = htmlEscape(title);
  const content = link && !link.username && !link.password
    ? '<a href="' + htmlEscape(link.href) + '"' +
      (banner.link_target === '_blank' ? ' target="_blank" rel="noopener noreferrer"' : '') +
      '>' + label + '</a>'
    : label;
  const copy = [banner.subtitle, banner.description]
    .filter(Boolean).map((line) => '<p>' + htmlEscape(line) + '</p>').join('');
  return '<article><' + headingTag + '>' + content + '</' + headingTag + '>' + copy + '</article>';
}

/** Only public reads go to the configured API origin. Caller credentials never enter the render. */
export function createRenderer({ apiOrigin, sites, shell, fetcher = fetch }) {
  const tenants = new Map(sites.map(({ origin, tenantId, apiOrigin: channelOrigin }) => {
    const base = new URL(origin);
    const upstream = new URL(channelOrigin ?? apiOrigin);
    if (!Number.isSafeInteger(tenantId) || tenantId < 1) throw new Error('Invalid configured tenant');
    if (!['https:', 'http:'].includes(upstream.protocol) || upstream.username || upstream.password) {
      throw new Error('Invalid configured API origin');
    }
    return [base.host, { base, tenantId, upstream: upstream.origin, channel: Boolean(channelOrigin) }];
  }));
  return async (request, response) => {
    const site = tenants.get(request.headers.host?.toLowerCase());
    const finish = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? '' : body);
    };
    if (!site) return finish(404, '');
    if (!['HEAD', 'GET'].includes(request.method)) return finish(405, '');
    try {
      const url = new URL(request.url, site.base);
      if (url.origin !== site.base.origin) return finish(404, '');
      const lang = url.searchParams.get('lang') === 'ar' ? 'ar' : 'en';
      const product = url.pathname.match(/^\/product\/([^/]+)\/?$/u);
      const page = url.pathname.match(/^\/page\/([^/]+)\/?$/u);
      const listing = url.pathname === '/shop' || url.pathname === '/';
      if (!product && !page && !listing) return finish(404, '');
      const publicUrl = new URL(url.pathname, site.base);
      for (const key of ['lang', 'categoryId', 'brandId', 'vendorId', 'minPrice', 'maxPrice', 'inStock', 'sort', 'search', 'page', 'minRating', 'attributeValueId']) {
        if (url.searchParams.has(key)) publicUrl.searchParams.set(key, url.searchParams.get(key));
      }
      const home = url.pathname === '/';
      const endpoint = new URL('/api/user/v1/' + (product ? 'storefront/products/' + encodeURIComponent(decodeURIComponent(product[1]))
        : page ? 'cms/pages/' + encodeURIComponent(decodeURIComponent(page[1])) : home ? 'storefront/home' : 'storefront/products'), site.upstream);
      if (listing) {
        for (const key of ['categoryId','brandId','vendorId','minPrice','maxPrice','inStock','sort','search','page','minRating','attributeValueId']) {
          if (url.searchParams.has(key)) endpoint.searchParams.set(key, url.searchParams.get(key));
        }
      }
      const headers = { Accept: 'application/json', 'Accept-Language': lang, 'X-Tenant-ID': String(site.tenantId) };
      const api = await fetcher(endpoint, { redirect: 'error', signal: AbortSignal.timeout(6000), headers });
      if (api.status === 404 && product && site.channel) {
        // Let the authenticated application check restricted products.
        return finish(200, shell.replace('</head>', '<meta name="robots" content="noindex,follow"></head>'));
      }
      if (!api.ok) return finish(api.status === 404 ? 404 : 503, '');
      const { data } = await api.json();
      const item = product ? data.product : page ? data : null;
      const seo = data.seo ?? {};
      let design = data.settings?.design;
      if (!design && !home) {
        // Presentation is optional here. A missing or unreachable design does not
        // change the canonical catalog or CMS response.
        try {
          const presentation = await fetcher(new URL('/api/user/v1/storefront/design', site.upstream), {
            redirect: 'error', signal: AbortSignal.timeout(1500), headers,
          });
          if (presentation.ok) design = (await presentation.json()).data?.design;
        } catch {
          design = null;
        }
      }
      const hero = design?.sections?.hero === false ? null : design?.hero?.[lang];
      const introduction = home ? null : design?.templates?.[product ? 'product' : page ? 'page' : 'shop']?.[lang];
      const siteName = design?.site_name;
      const name = plain(seo.title || item?.meta_title || item?.title || item?.name || (home ? siteName || site.base.hostname : introduction?.heading) || (lang === 'ar' ? 'تسوق المنتجات' : 'Shop products'));
      const description = plain(seo.description || item?.meta_description || item?.short_description || item?.description || item?.content || (home ? hero?.description || data.content_blocks?.[0]?.body : introduction?.description));
      const canonical = new URL(safeUrl(seo.canonical_url, site.base, true) || publicUrl.href);
      canonical.searchParams.delete('lang');
      if (lang === 'ar') canonical.searchParams.set('lang', 'ar');
      const alternates = ['en','ar'].map(locale => {
        const translated = new URL(canonical);
        translated.searchParams.set('lang', locale);
        return '<link data-storefront-seo rel="alternate" hreflang="'+locale+'" href="'+htmlEscape(translated.href)+'">';
      }).join('');
      const image = safeUrl(seo.og_image || item?.image_url, site.base) || safeUrl(design?.chrome?.share_image_url, site.base);
      const favicon = safeUrl(design?.chrome?.favicon_url, site.base);
      const head = '<link data-storefront-seo rel="canonical" href="'+htmlEscape(canonical.href)+'">'+alternates+
        '<meta data-storefront-seo property="og:type" content="'+(product ? 'product' : 'website')+'">'+
        '<meta data-storefront-seo property="og:title" content="'+htmlEscape(name)+'">'+
        (siteName ? '<meta data-storefront-seo property="og:site_name" content="'+htmlEscape(siteName)+'">' : '')+
        '<meta data-storefront-seo property="og:url" content="'+htmlEscape(canonical.href)+'">'+
        (description ? '<meta data-storefront-seo name="description" content="'+htmlEscape(description)+'"><meta data-storefront-seo property="og:description" content="'+htmlEscape(description)+'">' : '')+
        (image ? '<meta data-storefront-seo property="og:image" content="'+htmlEscape(image)+'">' : '')+
        (seo.noindex ? '<meta data-storefront-seo name="robots" content="noindex,follow">' : '')+
        (seo.json_ld ? '<script data-storefront-seo type="application/ld+json">'+JSON.stringify(seo.json_ld).replace(/</g,'\\u003c')+'</script>' : '');
      const products = home ? (data.sections ?? []).flatMap(section => section.products ?? []) : (data.data ?? []);
      const links = listing ? products.filter(p => p.slug).map(p => '<li><a href="/product/'+htmlEscape(encodeURIComponent(p.slug))+'?lang='+lang+'">'+htmlEscape(p.name || p.slug)+'</a></li>').join('') : '';
      const introductionMarkup = item && (introduction?.heading || introduction?.description) ?
        '<div data-storefront-copy>' +
          (introduction.heading ? '<p>'+htmlEscape(introduction.heading)+'</p>' : '') +
          (introduction.description ? '<p>'+htmlEscape(introduction.description)+'</p>' : '') +
        '</div>' : '';
      const visibleHeading = hero?.heading || (!home && !item ? introduction?.heading : null) || name;
      const visibleDescription = hero?.description || (!home && !item ? introduction?.description : null) || description;
      const heroBanners = home && design?.sections?.hero !== false
        ? (data.banners?.homepage_hero ?? []).filter((banner) => banner.title?.trim())
        : [];
      const placement = home && design?.sections?.promotions !== false
        ? 'homepage_promo'
        : product ? 'product_page_side' : null;
      const secondaryBanners = placement
        ? (data.banners?.[placement] ?? []).map((banner) => bannerMarkup(banner, site.base, 'h2')).join('')
        : '';
      const headingMarkup = heroBanners.length
        ? heroBanners.map((banner, i) => bannerMarkup(banner, site.base, i === 0 ? 'h1' : 'h2')).join('')
        : '<h1>'+htmlEscape(visibleHeading)+'</h1><p>'+htmlEscape(visibleDescription)+'</p>';
      const visible = '<main>'+introductionMarkup+headingMarkup+secondaryBanners+(links ? '<ul>'+links+'</ul>' : '')+'</main>';
      const icon = favicon ? '<link rel="icon" href="'+htmlEscape(favicon)+'">' : '';
      const index = icon ? shell.replace(/<link\b[^>]*\brel=["']icon["'][^>]*>/iu, '') : shell;
      finish(200, index.replace(/<html[^>]*>/i, '<html data-storefront-url="'+htmlEscape(publicUrl.pathname+publicUrl.search)+'" lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'">')
        .replace(/<title>.*?<\/title>/is, () => '<title>'+htmlEscape(name)+'</title>')
        .replace('</head>', () => icon+head+'</head>').replace('<app-root></app-root>', () => '<app-root>'+visible+'</app-root>'));
    } catch {
      finish(503, '');
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const shell = await readFile(process.env.STOREFRONT_INDEX || 'dist/Angular-Multitenancy-Ecommerce-Storefront-Frontend/browser/index.html','utf8');
  const handler = createRenderer({ shell, sites: JSON.parse(process.env.STOREFRONT_SITES || '[]'), apiOrigin: new URL(process.env.STOREFRONT_API_ORIGIN).origin });
  createServer(handler).listen(Number(process.env.PORT || 4305), '127.0.0.1');
}
