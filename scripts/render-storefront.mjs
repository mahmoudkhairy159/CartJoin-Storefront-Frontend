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

/** Only public reads go to the configured API origin. Caller credentials never enter the render. */
export function createRenderer({ apiOrigin, sites, shell, fetcher = fetch }) {
  const tenants = new Map(sites.map(({ origin, tenantId }) => {
    const base = new URL(origin);
    if (!Number.isSafeInteger(tenantId) || tenantId < 1) throw new Error('Invalid configured tenant');
    return [base.host, { base, tenantId }];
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
        : page ? 'cms/pages/' + encodeURIComponent(decodeURIComponent(page[1])) : home ? 'storefront/home' : 'storefront/products'), apiOrigin);
      if (listing) {
        for (const key of ['categoryId','brandId','vendorId','minPrice','maxPrice','inStock','sort','search','page','minRating','attributeValueId']) {
          if (url.searchParams.has(key)) endpoint.searchParams.set(key, url.searchParams.get(key));
        }
      }
      const api = await fetcher(endpoint, { redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { Accept: 'application/json', 'Accept-Language': lang, 'X-Tenant-ID': String(site.tenantId) } });
      if (!api.ok) return finish(api.status === 404 ? 404 : 503, '');
      const { data } = await api.json();
      const item = product ? data.product : page ? data : null;
      const seo = data.seo ?? {};
      const name = plain(seo.title || item?.meta_title || item?.title || item?.name || (home ? site.base.hostname : '') || (lang === 'ar' ? 'تسوق المنتجات' : 'Shop products'));
      const description = plain(seo.description || item?.meta_description || item?.short_description || item?.description || item?.content || (home ? data.content_blocks?.[0]?.body : null));
      const canonical = new URL(safeUrl(seo.canonical_url, site.base, true) || publicUrl.href);
      canonical.searchParams.delete('lang');
      if (lang === 'ar') canonical.searchParams.set('lang', 'ar');
      const alternates = ['en','ar'].map(locale => {
        const translated = new URL(canonical);
        translated.searchParams.set('lang', locale);
        return '<link data-storefront-seo rel="alternate" hreflang="'+locale+'" href="'+htmlEscape(translated.href)+'">';
      }).join('');
      const image = safeUrl(seo.og_image || item?.image_url, site.base);
      const head = '<link data-storefront-seo rel="canonical" href="'+htmlEscape(canonical.href)+'">'+alternates+
        '<meta data-storefront-seo property="og:type" content="'+(product ? 'product' : 'website')+'">'+
        '<meta data-storefront-seo property="og:title" content="'+htmlEscape(name)+'">'+
        '<meta data-storefront-seo property="og:url" content="'+htmlEscape(canonical.href)+'">'+
        (description ? '<meta data-storefront-seo name="description" content="'+htmlEscape(description)+'"><meta data-storefront-seo property="og:description" content="'+htmlEscape(description)+'">' : '')+
        (image ? '<meta data-storefront-seo property="og:image" content="'+htmlEscape(image)+'">' : '')+
        (seo.noindex ? '<meta data-storefront-seo name="robots" content="noindex,follow">' : '')+
        (seo.json_ld ? '<script data-storefront-seo type="application/ld+json">'+JSON.stringify(seo.json_ld).replace(/</g,'\\u003c')+'</script>' : '');
      const products = home ? (data.sections ?? []).flatMap(section => section.products ?? []) : (data.data ?? []);
      const links = listing ? products.filter(p => p.slug).map(p => '<li><a href="/product/'+htmlEscape(encodeURIComponent(p.slug))+'?lang='+lang+'">'+htmlEscape(p.name || p.slug)+'</a></li>').join('') : '';
      const visible = '<main><h1>'+htmlEscape(name)+'</h1><p>'+htmlEscape(description)+'</p>'+(links ? '<ul>'+links+'</ul>' : '')+'</main>';
      finish(200, shell.replace(/<html[^>]*>/i, '<html data-storefront-url="'+htmlEscape(publicUrl.pathname+publicUrl.search)+'" lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'">')
        .replace(/<title>.*?<\/title>/is, () => '<title>'+htmlEscape(name)+'</title>')
        .replace('</head>', () => head+'</head>').replace('<app-root></app-root>', () => '<app-root>'+visible+'</app-root>'));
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
