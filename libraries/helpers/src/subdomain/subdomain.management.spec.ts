import { describe, expect, it } from 'vitest';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';

describe('getCookieUrlFromDomain', () => {
  it('keeps the app name on a platform host, where browsers refuse a cookie for the shared suffix', () => {
    expect(getCookieUrlFromDomain('https://impulsa.fly.dev')).toBe(
      '.impulsa.fly.dev'
    );
    expect(getCookieUrlFromDomain('https://my-postiz.vercel.app')).toBe(
      '.my-postiz.vercel.app'
    );
  });

  it('shares the cookie across the subdomains of an own domain', () => {
    expect(getCookieUrlFromDomain('https://app.postiz.com')).toBe(
      '.postiz.com'
    );
    expect(getCookieUrlFromDomain('https://postiz.example.co.uk')).toBe(
      '.example.co.uk'
    );
  });

  it('falls back to the hostname when there is no registrable domain', () => {
    expect(getCookieUrlFromDomain('http://localhost:4200')).toBe('localhost');
  });
});
