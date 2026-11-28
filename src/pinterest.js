const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Locate an installed Chromium-based browser (Edge or Chrome) across platforms.
 */
function findBrowserExecutable() {
  if (process.env.BROWSER_EXECUTABLE_PATH && fs.existsSync(process.env.BROWSER_EXECUTABLE_PATH)) {
    return process.env.BROWSER_EXECUTABLE_PATH;
  }

  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
        ]
      : process.platform === 'darwin'
      ? [
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        ]
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];

  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(
      'No Edge or Chrome executable found. Set BROWSER_EXECUTABLE_PATH to your browser binary.'
    );
  }
  return found;
}

/**
 * Launch a headless browser with a temporary user-data-dir and return its CDP WebSocket URL.
 */
async function launchCdpSession() {
  const executablePath = findBrowserExecutable();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinterest-cdp-'));

  const proc = spawn(
    executablePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`Timed out waiting for browser DevTools port. stderr: ${stderr}`));
    }, 15000);

    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });

    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early with code ${code}: ${stderr}`));
    });
  });

  // Get the first page target WebSocket URL
  const portMatch = wsBrowserUrl.match(/:(\d+)\//);
  const port = portMatch[1];
  const targetsRes = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) {
    proc.kill();
    throw new Error('No page target found in browser DevTools.');
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', (e) => reject(new Error(`WebSocket error: ${e.message || e}`)), {
      once: true,
    });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) fn(msg.params);
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  function on(method, fn) {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  }

  async function close() {
    try {
      ws.close();
    } catch {}
    try {
      proc.kill();
    } catch {}
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }

  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Emulation.setUserAgentOverride', { userAgent: USER_AGENT, acceptLanguage: 'en-US,en' });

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
      await send('Network.setCookies', { cookies });
    }
  }

  return { send, on, close };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Normalize a raw Pinterest pin object from BaseSearchResource or PinResource JSON.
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
 * Search Pinterest pins by keyword using headless Edge/Chrome via CDP.
 */
async function searchPins(query, limit = 15) {
  const maxResults = Math.max(1, Math.min(Number(limit) || 15, 50));
  const cdp = await launchCdpSession();

  try {
    const collected = new Map();
    const matchingRequestIds = new Set();
    const pendingBodies = [];

    cdp.on('Network.responseReceived', (params) => {
      if (params.response?.url?.includes('BaseSearchResource/get')) {
        matchingRequestIds.add(params.requestId);
      }
    });

    cdp.on('Network.loadingFinished', (params) => {
      if (!matchingRequestIds.has(params.requestId)) return;
      matchingRequestIds.delete(params.requestId);
      const p = cdp
        .send('Network.getResponseBody', { requestId: params.requestId })
        .then((res) => {
          const text = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body;
          const json = JSON.parse(text);
          const results = json?.resource_response?.data?.results || [];
          for (const item of results) {
            if (item?.type && item.type !== 'pin') continue;
            const normalized = normalizeApiPin(item);
            if (normalized && !collected.has(normalized.id)) {
              collected.set(normalized.id, normalized);
            }
          }
        })
        .catch(() => {});
      pendingBodies.push(p);
    });

    const searchUrl = `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}`;
    await cdp.send('Page.navigate', { url: searchUrl });

    // Wait for BaseSearchResource results to arrive
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      await Promise.allSettled(pendingBodies.splice(0));
      if (collected.size > 0) break;
    }

    // Scroll to fetch more batches if needed
    let scrollAttempts = 0;
    while (collected.size < maxResults && scrollAttempts < 4) {
      const prevSize = collected.size;
      await cdp.send('Runtime.evaluate', { expression: 'window.scrollBy(0, window.innerHeight * 2)' });
      await sleep(1500);
      await Promise.allSettled(pendingBodies.splice(0));
      if (collected.size === prevSize) break;
      scrollAttempts += 1;
    }

    // Fallback to DOM extraction if API interception returned nothing
    if (collected.size === 0) {
      const evalRes = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const results = [];
          const seen = new Set();
          for (const a of document.querySelectorAll('a[href*="/pin/"]')) {
            const href = a.getAttribute('href') || '';
            const match = href.match(/\\/pin\\/([^/?#]+)/);
            if (!match || seen.has(match[1])) continue;
            const img = a.querySelector('img');
            if (!img || !img.src || img.src.includes('60x60')) continue;
            seen.add(match[1]);
            results.push({
              id: match[1],
              pin_url: 'https://www.pinterest.com/pin/' + match[1] + '/',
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
              board: ''
            });
          }
          return results;
        })()`,
      });
      for (const pin of evalRes?.result?.value || []) {
        collected.set(pin.id, pin);
      }
    }

    return Array.from(collected.values()).slice(0, maxResults);
  } finally {
    await cdp.close();
  }
}

/**
 * Fetch detailed metadata for a specific Pinterest pin URL or ID.
 */
async function getPinDetails(pinUrlOrId) {
  const idMatch = String(pinUrlOrId).match(/\/pin\/([^/?#]+)/);
  const pinUrl = idMatch
    ? `https://www.pinterest.com/pin/${idMatch[1]}/`
    : `https://www.pinterest.com/pin/${encodeURIComponent(String(pinUrlOrId).trim())}/`;

  const cdp = await launchCdpSession();
  try {
    let apiPin = null;
    const matchingRequestIds = new Set();
    const pendingBodies = [];

    cdp.on('Network.responseReceived', (params) => {
      if (params.response?.url?.includes('PinResource/get')) {
        matchingRequestIds.add(params.requestId);
      }
    });

    cdp.on('Network.loadingFinished', (params) => {
      if (!matchingRequestIds.has(params.requestId)) return;
      matchingRequestIds.delete(params.requestId);
      const p = cdp
        .send('Network.getResponseBody', { requestId: params.requestId })
        .then((res) => {
          const text = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body;
          const json = JSON.parse(text);
          const data = json?.resource_response?.data;
          if (data && data.id) apiPin = data;
        })
        .catch(() => {});
      pendingBodies.push(p);
    });

    await cdp.send('Page.navigate', { url: pinUrl });
    for (let i = 0; i < 16; i++) {
      await sleep(500);
      await Promise.allSettled(pendingBodies.splice(0));
      if (apiPin) break;
    }

    const evalRes = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const getMeta = (prop) =>
          document.querySelector('meta[property="' + prop + '"]')?.getAttribute('content') ||
          document.querySelector('meta[name="' + prop + '"]')?.getAttribute('content') ||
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
          canonicalUrl: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || window.location.href
        };
      })()`,
    });

    const meta = evalRes?.result?.value || {};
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
    await cdp.close();
  }
}

module.exports = { searchPins, getPinDetails };
