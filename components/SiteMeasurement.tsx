'use client';

import {useEffect, useRef} from 'react';
import {reportSiteEvent} from '../lib/site-events';

export default function SiteMeasurement() {
  const recorded = useRef(false);
  useEffect(() => {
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
