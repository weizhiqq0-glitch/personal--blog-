// Preserve legacy aliases and in-page hashes such as #articles.
export function routeFromHash(hash) {
  const path = hash.slice(1) || '/';
  return path === '/security' ? '/admin/security' : path === '/appearance' ? '/admin/appearance' : path;
}
export const isHomeRoute = route => !route.startsWith('/') || route === '/';
export const isArticleListRoute = route => isHomeRoute(route) || route === '/archive' || route.startsWith('/tags/');
export const isManagementRoute = route => route.startsWith('/admin') || route === '/management';
