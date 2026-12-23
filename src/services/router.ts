import { CountryRouteSlug, isCountryEditionSlug } from '../utils/countryEditions';

export type RouteInfo =
  | { type: 'home' }
  | { type: 'affiliate'; productSlug?: string }
  | { type: 'portfolio'; secretSlug: string; demoTemplate?: string }
  | { type: 'country'; country: CountryRouteSlug }
  | { type: 'article'; slug: string; country?: CountryRouteSlug }
  | { type: 'page'; slug: string }
  | { type: 'author'; slug: string }
  | { type: 'category'; slug: string }
  | { type: 'admin'; view: string; subParam?: any };

/**
 * Parses the current window.location.pathname into a structured RouteInfo.
 */
export function parseCurrentRoute(
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/'
): RouteInfo {
  // Normalize path
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const lowerPath = cleanPath.toLowerCase();

  // Standalone Private Fiverr Demo Portfolio: /p/:secretSlug or /p/:secretSlug/demo/:template
  if (lowerPath === '/p' || lowerPath.startsWith('/p/')) {
    const parts = cleanPath.split('/').filter(Boolean);
    const secretSlug = parts[1] ? decodeURIComponent(parts[1]).toLowerCase() : '';
    const demoTemplate =
      parts[2]?.toLowerCase() === 'demo' && parts[3]
        ? decodeURIComponent(parts[3]).toLowerCase()
        : undefined;
    return {
      type: 'portfolio',
      secretSlug: secretSlug || 'invalid',
      demoTemplate,
    };
  }

  if (lowerPath === '/affiliated-produts' || lowerPath === '/affiliated-products') {
    return { type: 'affiliate' };
  }

  if (lowerPath.startsWith('/affiliated-produts/') || lowerPath.startsWith('/affiliated-products/')) {
    const rest = cleanPath.replace(/^\/affiliated-(?:produts|products)\//i, '').split('/')[0];
    if (rest) {
      return { type: 'affiliate', productSlug: decodeURIComponent(rest) };
    }
    return { type: 'affiliate' };
  }

  // Admin routing: /admin or /admin/:view
  if (cleanPath.startsWith('/admin')) {
    const parts = cleanPath.split('/').filter(Boolean);
    const view = parts[1] || 'dashboard';
    return { type: 'admin', view };
  }

  // Country edition & country article routing:
  // /usa, /uk, /canada, /australia OR /usa/:slug, /uk/:slug, ...
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length >= 1 && isCountryEditionSlug(segments[0])) {
    const country = segments[0].toLowerCase() as CountryRouteSlug;
    if (segments.length === 1) {
      return { type: 'country', country };
    }
    return {
      type: 'article',
      country,
      slug: decodeURIComponent(segments[1]),
    };
  }

  // Legacy Article routing: /news/:slug or /article/:slug
  if (cleanPath.startsWith('/news/') || cleanPath.startsWith('/article/')) {
    const slug = cleanPath.replace(/^\/(news|article)\//, '').split('/')[0];
    if (slug) {
      return { type: 'article', slug: decodeURIComponent(slug) };
    }
  }

  // Author routing: /author/:slug
  if (lowerPath === '/author' || lowerPath.startsWith('/author/')) {
    const slug = cleanPath.replace(/^\/author\/?/i, '').split('/')[0];
    return { type: 'author', slug: decodeURIComponent(slug || 'alif-sheen').toLowerCase() };
  }

  // Custom Page routing: /page/:slug
  if (cleanPath.startsWith('/page/')) {
    const slug = cleanPath.replace(/^\/page\//, '').split('/')[0];
    if (slug) {
      return { type: 'page', slug: decodeURIComponent(slug) };
    }
  }

  // Category routing: /category/:slug
  if (cleanPath.startsWith('/category/')) {
    const slug = cleanPath.replace(/^\/category\//, '').split('/')[0];
    if (slug) {
      return { type: 'category', slug: decodeURIComponent(slug) };
    }
  }

  return { type: 'home' };
}

/**
 * Pushes a new URL to the browser address bar and emits a route changed event.
 */
export function navigateTo(path: string, state: any = null) {
  if (typeof window === 'undefined') return;

  const targetPath = path.startsWith('/') ? path : '/' + path;
  if (window.location.pathname !== targetPath) {
    window.history.pushState(state, '', targetPath);
  }
  window.dispatchEvent(new CustomEvent('app:route-changed', { detail: { path: targetPath, state } }));
}

/**
 * Replaces the current URL without adding a new history entry.
 */
export function replaceRoute(path: string, state: any = null) {
  if (typeof window === 'undefined') return;

  const targetPath = path.startsWith('/') ? path : '/' + path;
  window.history.replaceState(state, '', targetPath);
  window.dispatchEvent(new CustomEvent('app:route-changed', { detail: { path: targetPath, state } }));
}
