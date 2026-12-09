type Props = Record<string, string | number | boolean>;
export type AnalyticsWindow = Window & {
  __shipsiteEvents?: {name: string; path: string; at: string}[];
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  plausible?: (name: string, options: {props: Props}) => void;
  clarity?: ((...args: unknown[]) => void) & {q?: IArguments[]};
};

export function reportSiteEvent(name: string, props: Props = {}) {
  const browser: AnalyticsWindow = window;
  const path = location.pathname;
  (browser.__shipsiteEvents ??= []).push({name, path, at: new Date().toISOString()});
  const body = new Blob([JSON.stringify({name, path, props})], {type: 'application/json'});
  let queued = false;
  try { queued = navigator.sendBeacon?.('/api/_site/events', body) ?? false; } catch { /* Use fetch below. */ }
  if (!queued) {
    void fetch('/api/_site/events', {method: 'POST', body, keepalive: true})
      .then(response => response.body?.cancel()).catch(() => {});
  }
  if (process.env.NEXT_PUBLIC_BUILD_ENV !== 'production') return;
  try {
    // GA4 sends the page view when its production tag is configured.
    if (name !== 'page_view') browser.gtag?.('event', name, props);
    browser.plausible?.(name, {props});
    browser.clarity?.('event', name);
    browser.clarity?.('set', 'funnel_step', name);
    browser.dataLayer?.push({event: name, ...props});
  } catch { /* A vendor cannot interrupt the tool. */ }
}
