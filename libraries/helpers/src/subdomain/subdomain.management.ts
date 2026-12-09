import { parse } from 'tldts';

export function getCookieUrlFromDomain(domain: string) {
  // Platform hosts such as fly.dev or vercel.app are public suffixes, and
  // browsers drop a cookie set for them, so the app's own name has to stay in
  const url = parse(domain, { allowPrivateDomains: true });
  return url.domain! ? '.' + url.domain! : url.hostname!;
}
