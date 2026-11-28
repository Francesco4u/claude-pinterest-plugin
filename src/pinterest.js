const { chromium } = require('playwright');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Launch a headless browser using installed Edge/Chrome first, falling back to Playwright Chromium.
 */
async function launchBrowser() {
  const customPath = process.env.BROWSER_EXECUTABLE_PATH;
  if (customPath) {
    return chromium.launch({ executablePath: customPath, headless: true });
  }

  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // Try next available browser channel
    }
  }

  return chromium.launch({ headless: true });
}

/**
 * Create a browser context with realistic headers and optional PINTEREST_COOKIE support.
 */
async function createContext(browser) {
  const context = await browser.newContext({
    userAgent: USER_AGENT,
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
  });

  const rawCookie = process.env.PINTEREST_COOKIE;
  if (rawCookie && rawCookie.trim()) {
    const cookies = rawCookie
      .split(';')
      .map((pair) => {
        const idx = pair.indexOf('=');
        if (idx === -1) return null;
        return {
          name: pair.slice(0, idx).trim(),
          value: pair.slice(idx + 1).trim(),
          domain: '.pinterest.com',
          path: '/',
        };
      })
      .filter(Boolean);

    if (cookies.length > 0) {
      await context.addCookies(cookies);
    }
  }

  return context;
}

/**
 * Normalize a raw Pinterest pin object from BaseSearchResource or hydration JSON.
 */
function normalizeApiPin(pin) {
  if (!pin || !pin.id) return null;

  const orig = pin.images?.orig || pin.images?.['736x'] || pin.images?.['474x'];
  const thumb = pin.images?.['236x'] || pin.images?.['474x'] || orig;
  if (!orig?.url) return null;

  return {
    id: String(pin.id),
    pin_url: `https://www.pinterest.com/pin/${pin.id}/`,
    title: pin.grid_title || pin.title || pin.auto_alt_text || '',
    description: pin.description || '',
    source_url: pin.link || '',
    domain: pin.domain || '',
    dominant_color: pin.dominant_color || '',
    image_url: orig.url,
    thumbnail_url: thumb?.url || orig.url,
    width: orig.width || null,
    height: orig.height || null,
    pinner: pin.pinner?.username || '',
    board: pin.board?.name || '',
  };
}

/**
 * Search Pinterest pins by keyword using Playwright and internal search API interception.
 * Falls back to DOM scraping if API interception yields no results.
 */
async function searchPins(query, limit = 15) {
  const maxResults = Math.max(1, Math.min(Number(limit) || 15, 50));
  const browser = await launchBrowser();

  try {
    const context = await createContext(browser);
    const page = await context.newPage();
    const collected = new Map();

    page.on('response', async (res) => {
      if (!res.url().includes('BaseSearchResource/get')) return;
      try {
        const json = await res.json();
        const results = json?.resource_response?.data?.results || [];
        for (const item of results) {
          if (item?.type && item.type !== 'pin') continue;
          const normalized = normalizeApiPin(item);
          if (normalized && !collected.has(normalized.id)) {
            collected.set(normalized.id, normalized);
          }
        }
      } catch {
        // Ignore non-JSON or aborted responses
      }
    });

    const searchUrl = `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}`;
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

    // Scroll to load additional batches if the user requested more than initial ~24 pins
    let scrollAttempts = 0;
    while (collected.size < maxResults && scrollAttempts < 4) {
      const prevSize = collected.size;
      await page.evaluate(() => window.scrollBy(0, window.innerHeight * 2));
      await page.waitForTimeout(1500);
      if (collected.size === prevSize) break;
      scrollAttempts += 1;
    }

    // Fallback to DOM extraction if API interception returned nothing
    if (collected.size === 0) {
      const domPins = await page.evaluate(() => {
        const results = [];
        const seen = new Set();
        for (const a of document.querySelectorAll('a[href*="/pin/"]')) {
          const href = a.getAttribute('href') || '';
          const match = href.match(/\/pin\/([^/?#]+)/);
          if (!match || seen.has(match[1])) continue;
          const img = a.querySelector('img');
          if (!img || !img.src || img.src.includes('60x60')) continue;
          seen.add(match[1]);
          results.push({
            id: match[1],
            pin_url: `https://www.pinterest.com/pin/${match[1]}/`,
            title: a.getAttribute('aria-label') || img.getAttribute('alt') || '',
            description: '',
            source_url: '',
            domain: '',
            dominant_color: '',
            image_url: img.src,
            thumbnail_url: img.src,
            width: img.naturalWidth || null,
            height: img.naturalHeight || null,
            pinner: '',
            board: '',
          });
        }
        return results;
      });
      for (const pin of domPins) {
        collected.set(pin.id, pin);
      }
    }

    return Array.from(collected.values()).slice(0, maxResults);
  } finally {
    await browser.close();
  }
}

/**
 * Fetch detailed metadata (title, description, source link, high-res image, related tags) for a specific pin.
 */
async function getPinDetails(pinUrlOrId) {
  const idMatch = String(pinUrlOrId).match(/\/pin\/([^/?#]+)/);
  const pinUrl = idMatch
    ? `https://www.pinterest.com/pin/${idMatch[1]}/`
    : `https://www.pinterest.com/pin/${encodeURIComponent(String(pinUrlOrId).trim())}/`;

  const browser = await launchBrowser();
  try {
    const context = await createContext(browser);
    const page = await context.newPage();

    let apiPin = null;
    page.on('response', async (res) => {
      if (!res.url().includes('PinResource/get')) return;
      try {
        const json = await res.json();
        const data = json?.resource_response?.data;
        if (data && data.id) apiPin = data;
      } catch {
        // Ignore parse errors
      }
    });

    await page.goto(pinUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});

    const meta = await page.evaluate(() => {
      const getMeta = (prop) =>
        document.querySelector(`meta[property="${prop}"]`)?.getAttribute('content') ||
        document.querySelector(`meta[name="${prop}"]`)?.getAttribute('content') ||
        '';
      const h1 = document.querySelector('h1')?.textContent?.trim() || '';
      const mainImg =
        document.querySelector('img[src*="i.pinimg.com/originals"]') ||
        document.querySelector('img[src*="i.pinimg.com/736x"]') ||
        document.querySelector('img[src*="i.pinimg.com"]');
      return {
        ogTitle: getMeta('og:title'),
        ogDescription: getMeta('og:description') || getMeta('description'),
        ogImage: getMeta('og:image'),
        h1,
        imgSrc: mainImg?.getAttribute('src') || '',
        imgAlt: mainImg?.getAttribute('alt') || '',
        canonicalUrl: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || window.location.href,
      };
    });

    if (apiPin) {
      const normalized = normalizeApiPin(apiPin);
      return {
        ...normalized,
        title: normalized.title || meta.h1 || meta.ogTitle || meta.imgAlt,
        description: normalized.description || meta.ogDescription,
        pin_url: meta.canonicalUrl || normalized.pin_url,
      };
    }

    return {
      id: idMatch ? idMatch[1] : String(pinUrlOrId),
      pin_url: meta.canonicalUrl || pinUrl,
      title: meta.h1 || meta.ogTitle || meta.imgAlt || '',
      description: meta.ogDescription || '',
      source_url: '',
      domain: '',
      dominant_color: '',
      image_url: meta.imgSrc || meta.ogImage || '',
      thumbnail_url: meta.ogImage || meta.imgSrc || '',
      width: null,
      height: null,
      pinner: '',
      board: '',
    };
  } finally {
    await browser.close();
  }
}

module.exports = { searchPins, getPinDetails };
