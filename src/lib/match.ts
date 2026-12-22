/** Which saved login belongs to which site. Used by the browser extension before it fills anything. */

function parse(url: string): URL | null {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return null;
  }
}

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1';

/**
 * True when the page is the saved site or one of its subdomains. Look-alikes such as
 * "github.com.evil.io" never match, and a login is never offered to an insecure http page
 * unless it was saved with an http address.
 */
export function matchesSite(savedUrl: string, pageUrl: string): boolean {
  const saved = savedUrl.trim() ? parse(savedUrl.trim()) : null;
  const page = parse(pageUrl);
  if (!saved || !page || !/^https?:$/.test(page.protocol)) return false;
  if (page.protocol === 'http:' && saved.protocol !== 'http:' && !isLocal(page.hostname)) return false;
  const site = saved.hostname.replace(/^www\./, '');
  if (!site.includes('.') && !isLocal(site)) return false;
  return page.hostname === site || (!/^[\d.]+$/.test(site) && page.hostname.endsWith(`.${site}`));
}
