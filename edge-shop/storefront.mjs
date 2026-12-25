const routes = [
  [/^\/$/, 'home', 'Chion'],
  [/^\/products$/, 'catalog', 'Products'],
  [/^\/products\/[12]$/, 'detail', 'Details'],
  [/^\/checkout\/[12]$/, 'checkout', 'Checkout'],
  [/^\/orders$/, 'history', 'Orders'],
  [/^\/orders\/[a-f0-9-]{36}$/, 'order', 'Order'],
]
export function storefront(req, page) {
  if (!['GET','HEAD'].includes(req.method)) return
  const path = new URL(req.url).pathname
  const route = routes.find(([pattern]) => pattern.test(path))
  if (!route) return
  const html = page.replace('data-view=""','data-view="'+route[1]+'"')
    .replace('<title>Chion</title>', '<title>'+route[2]+' · chion.cc</title>')
  return new Response(req.method==='HEAD'?null:html,{headers:{
    'content-type':'text/html; charset=utf-8',
    'x-robots-tag':'noindex, nofollow',
    'content-security-policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    'referrer-policy':'no-referrer',
    'cache-control':'no-store'
  }})
}
