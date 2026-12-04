/**
 * Beveiligingsheaders voor de statische beheer-app (de API zet zijn eigen headers).
 * - CSP: alleen eigen scripts en stijlen; foto's van onze eigen API of Vercel Blob; geen frames.
 * - Referrer-Policy no-referrer: het inlogtoken in de URL lekt zo nooit via een Referer.
 * - X-Frame-Options en frame-ancestors: geen clickjacking van de beheer-app.
 */
export const csp = [
  "default-src 'self'",
  "script-src 'self'",
  // React zet inline style-attributen; scripts blijven strikt.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const securityHeaders = {
  "Content-Security-Policy": csp,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Route die de headers op alle niet-API-paden zet (de API beheert zijn eigen headers). */
export const headerRoute = {
  src: "^/(?!api(?:/|$)).*$",
  headers: securityHeaders,
  continue: true,
};
