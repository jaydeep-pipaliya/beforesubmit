import { getDomain } from 'tldts';

const VENDORS: Record<string, string[]> = {
  'Meta Pixel': ['facebook.com', 'facebook.net', 'fbcdn.net', 'meta.com'],
  'X / Twitter Pixel': ['x.com', 'twitter.com', 't.co', 'ads-twitter.com', 'twimg.com'],
  'Reddit Pixel': ['reddit.com', 'redditstatic.com', 'redditmedia.com'],
  'TikTok Pixel': ['tiktok.com', 'tiktokw.us', 'ttwstatic.com', 'tiktokcdn.com', 'tiktokcdn-us.com'],
  'Google Ads / GA / GTM': [
    'google-analytics.com', 'googletagmanager.com', 'doubleclick.net', 'googleadservices.com',
    'googlesyndication.com', 'google.com', 'gstatic.com', 'analytics.google.com',
  ],
  'LinkedIn Insight': ['linkedin.com', 'licdn.com'],
  'Microsoft Ads (UET)': ['bing.com'],
  'Microsoft Clarity': ['clarity.ms'],
  'Snap Pixel': ['snapchat.com', 'sc-static.net'],
  'Pinterest Tag': ['pinterest.com', 'pinimg.com'],
  'OpenAI Ads Pixel': ['bzr.openai.com', 'bzrcdn.openai.com'],
  Acoustic: ['goacoustic.com', 'brilliantcollector.com'],
  HubSpot: [
    'hubspot.com', 'hs-analytics.net', 'hs-scripts.com', 'hsforms.com', 'hsforms.net',
    'hscollectedforms.net', 'hubapi.com', 'hs-banner.com', 'usemessages.com',
  ],
  Hotjar: ['hotjar.com', 'hotjar.io'],
  FullStory: ['fullstory.com'],
  Segment: ['segment.com', 'segment.io'],
  Klaviyo: ['klaviyo.com'],
  Amplitude: ['amplitude.com'],
  Mixpanel: ['mixpanel.com', 'mxpnl.com'],
  Heap: ['heapanalytics.com', 'heap.io'],
  'Quantum Metric': ['quantummetric.com'],
  'Adobe Analytics': ['demdex.net', 'omtrdc.net', 'adobedc.net'],
  Criteo: ['criteo.com', 'criteo.net'],
  LogRocket: ['logrocket.io', 'logrocket.com', 'lr-ingest.io', 'lr-ingest.com'],
  Mouseflow: ['mouseflow.com'],
  'Crazy Egg': ['crazyegg.com'],
  Bugsnag: ['bugsnag.com'],
  Sentry: ['sentry.io', 'sentry-cdn.com'],
  'Datadog RUM': ['datadoghq.com', 'datadoghq.eu', 'browser-intake-datadoghq.com'],
  'New Relic': ['nr-data.net', 'newrelic.com'],
  Rollbar: ['rollbar.com'],
  'Yahoo / Taboola': ['yahoo.com', 'taboola.com'],
  Outbrain: ['outbrain.com'],
};

const VENDOR_BY_DOMAIN = new Map<string, string>();
for (const [name, domains] of Object.entries(VENDORS)) {
  for (const d of domains) VENDOR_BY_DOMAIN.set(d, name);
}

export const VENDOR_NAMES = Object.keys(VENDORS);

export function vendorFor(host: string): string | undefined {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const name = VENDOR_BY_DOMAIN.get(labels.slice(i).join('.'));
    if (name) return name;
  }
  return undefined;
}

/** Registrable domain (eTLD+1) with private suffixes honored, falling back to the bare host for IPs and single-label hosts. */
export function siteOf(host: string): string {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return getDomain(h, { allowPrivateDomains: true }) ?? h;
}

const NETWORK = /^(https?|wss?):$/;

export function parseUrl(url: string, base?: string): URL | null {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}

/**
 * A request is third-party only when it leaves the page's registrable domain.
 * Subdomains of the same site (api.bank.com from www.bank.com) are first-party, so
 * they never produce alerts. Non-network schemes (data:, blob:, about:) never leave the browser.
 */
export function isThirdParty(pageUrl: string, requestUrl: string): boolean {
  const page = parseUrl(pageUrl);
  const req = parseUrl(requestUrl, pageUrl);
  if (!page || !req || !NETWORK.test(req.protocol)) return false;
  if (!NETWORK.test(page.protocol)) return true;
  return siteOf(page.hostname) !== siteOf(req.hostname);
}
