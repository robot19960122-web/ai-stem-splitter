'use client';

import {useEffect} from 'react';
import type {AnalyticsWindow} from '../lib/site-events';
import siteConfig from '../lib/site-config.json';

type Tags = {ga4?: string; clarity?: string; gtm?: string; cloudflare?: string; plausible?: {src: string; domain: string}};
let loaded = false;

export default function AnalyticsTags() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== 'production' || loaded) return;
    const {analyticsTags} = siteConfig as typeof siteConfig & {analyticsTags?: Tags};
    if (!analyticsTags) return;
    loaded = true;

    const browser: AnalyticsWindow = window;
    const {ga4, clarity, gtm, cloudflare, plausible} = analyticsTags;
    function append(src: string, attrs: Record<string, string> = {}) {
      const tag = document.createElement('script');
      tag.src = src;
      tag.async = true;
      for (const [name, value] of Object.entries(attrs)) tag.setAttribute(name, value);
      document.head.appendChild(tag);
    }

    if (ga4 || gtm) browser.dataLayer = browser.dataLayer || [];
    if (ga4) {
      browser.gtag = function () { browser.dataLayer!.push(arguments); };
      browser.gtag('js', new Date());
      browser.gtag('config', ga4);
      append(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`);
    }
    if (clarity) {
      browser.clarity = browser.clarity || function () { (browser.clarity!.q ||= []).push(arguments); };
      append(`https://www.clarity.ms/tag/${encodeURIComponent(clarity)}`);
    }
    if (gtm) {
      browser.dataLayer!.push({'gtm.start': Date.now(), event: 'gtm.js'});
      append(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtm)}`);
    }
    if (cloudflare) append('https://static.cloudflareinsights.com/beacon.min.js', {'data-cf-beacon': JSON.stringify({token: cloudflare})});
    if (plausible?.src && plausible.domain) {
      const queue: unknown[][] = [];
      browser.plausible ??= Object.assign((...args: unknown[]) => { queue.push(args); }, {q: queue});
      append(plausible.src, {'data-domain': plausible.domain});
    }
  }, []);
  return null;
}
