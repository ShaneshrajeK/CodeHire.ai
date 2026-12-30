const PUBLIC_APP_URL_STORAGE_KEY = 'codehire.publicAppUrl';

export function isPrivatePreviewUrl(urlOrOrigin: string): boolean {
  try {
    const hostname = urlOrOrigin.includes('://')
      ? new URL(urlOrOrigin).hostname
      : urlOrOrigin;
    return hostname.toLowerCase().startsWith('ais-dev-');
  } catch {
    return urlOrOrigin.toLowerCase().includes('ais-dev-');
  }
}

export function normalizeAppOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return window.location.origin;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return window.location.origin;
    }
    return parsed.origin;
  } catch {
    return window.location.origin;
  }
}

export function readInitialPublicAppUrl(): string {
  try {
    const saved = window.localStorage.getItem(PUBLIC_APP_URL_STORAGE_KEY);
    if (saved && saved.trim().length > 0) {
      return normalizeAppOrigin(saved);
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
  return window.location.origin;
}

export function savePublicAppUrl(raw: string): void {
  try {
    const trimmed = raw.trim();
    if (!trimmed) {
      window.localStorage.removeItem(PUBLIC_APP_URL_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(PUBLIC_APP_URL_STORAGE_KEY, normalizeAppOrigin(trimmed));
  } catch {
    // Ignore storage access errors.
  }
}

export function buildShareableLink(baseUrl: string, acceptPath: string): string {
  const origin = normalizeAppOrigin(baseUrl);
  const path = acceptPath.startsWith('/') ? acceptPath : `/${acceptPath}`;
  return `${origin}${path}`;
}
