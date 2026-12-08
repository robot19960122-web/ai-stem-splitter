'use client';

import {useEffect, useRef} from 'react';
import {reportSiteEvent, type AnalyticsWindow} from '../lib/site-events';
import config from '../lib/site-config.json';

type Tags = {ga4?: string; gtm?: string; clarity?: string; cloudflare?: string; plausible?: {src: string; domain: string}};
let tagsLoaded = false;

function loadTags() {
  if (process.env.NEXT_PUBLIC_BUILD_ENV !== 'production' || tagsLoaded) return;
  tagsLoaded = true;
  const {analyticsTags} = config as typeof config & {analyticsTags?: Tags};
  if (!analyticsTags) return;
  const browser: AnalyticsWindow = window;
  function append(src: string, attrs: Record<string, string> = {}) {
    const tag = document.createElement('script');
    tag.async = true;
    tag.src = src;
    for (const [name, value] of Object.entries(attrs)) tag.setAttribute(name, value);
    document.head.append(tag);
  }
  const {ga4, gtm, clarity, cloudflare, plausible} = analyticsTags;
  if (ga4 || gtm) browser.dataLayer ??= [];
  if (ga4) {
    browser.gtag ??= function () { browser.dataLayer?.push(arguments); };
    browser.gtag('js', new Date());
    browser.gtag('config', ga4, {send_page_view: false});
    append(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`);
  }
  if (gtm) {
    browser.dataLayer?.push({'gtm.start': Date.now(), event: 'gtm.js'});
    append(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtm)}`);
  }
  if (clarity) {
    browser.clarity ??= function () { (browser.clarity!.q ??= []).push(arguments); };
    append(`https://www.clarity.ms/tag/${encodeURIComponent(clarity)}`);
  }
  if (cloudflare) append('https://static.cloudflareinsights.com/beacon.min.js', {'data-cf-beacon': JSON.stringify({token: cloudflare})});
  if (plausible?.src && plausible.domain) {
    const queue: unknown[][] = [];
    browser.plausible ??= Object.assign((...args: unknown[]) => { queue.push(args); }, {q: queue});
    append(plausible.src, {'data-domain': plausible.domain});
  }
}

export default function SiteMeasurement() {
  const recorded = useRef(false);
  useEffect(() => {
    loadTags();
    const triggers = ['pointerdown', 'keydown', 'drop', 'wheel'] as const;
    function recordVisit(event: Event) {
      if (!event.isTrusted || recorded.current) return;
      recorded.current = true;
      detach();
      const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const from = document.referrer ? new URL(document.referrer).hostname : undefined;
      const entrance = (!from || from !== location.hostname) && navigation?.type !== 'reload';
      const source = new URLSearchParams(location.search).get('utm_source');
      reportSiteEvent('visit');
      reportSiteEvent('page_view', entrance ? {
        entrance: true,
        ...(from && {referrer: from.slice(0, 80)}),
        ...(source && /^[\w.-]{1,64}$/.test(source) && {utm_source: source}),
      } : {});
    }
    function detach() { for (const type of triggers) window.removeEventListener(type, recordVisit, true); }
    for (const type of triggers) window.addEventListener(type, recordVisit, {capture: true, passive: true});
    return detach;
  }, []);
  return null;
}
