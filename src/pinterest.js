const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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
 * Obtain anonymous Pinterest session cookies and CSRF token via pure HTTP fetch.
 * Merges optional PINTEREST_COOKIE if provided by the user.
 */
async function getPinterestSession() {
  const res = await fetch('https://www.pinterest.com/', {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });

  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const cookieMap = new Map();

  for (const raw of setCookies) {
    const pair = raw.split(';')[0];
    const idx = pair.indexOf('=');
    if (idx > 0) cookieMap.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }

  if (process.env.PINTEREST_COOKIE) {
    for (const pair of process.env.PINTEREST_COOKIE.split(';')) {
      const idx = pair.indexOf('=');
      if (idx > 0) cookieMap.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }

  const csrfToken = cookieMap.get('csrftoken') || '';
  const cookieHeader = Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

  return { csrfToken, cookieHeader };
}

/**
 * Search Pinterest pins via pure HTTP (BaseSearchResource/get with session CSRF token).
 * Works in any environment without requiring a browser binary.
 */
async function searchPinsHttp(query, maxResults) {
  const { csrfToken, cookieHeader } = await getPinterestSession();
  if (!csrfToken) {
    throw new Error('Could not obtain Pinterest CSRF token');
  }

  const collected = new Map();
  let bookmark = null;
  const sourceUrl = `/search/pins/?q=${encodeURIComponent(query)}`;

  for (let page = 0; page < 4 && collected.size < maxResults; page++) {
    const options = {
      query,
      scope: 'pins',
      auto_correction_disabled: false,
      page_size: 25,
    };
    if (bookmark) {
      options.bookmarks = [bookmark];
    }

    const apiUrl =
      'https://www.pinterest.com/resource/BaseSearchResource/get/?' +
      new URLSearchParams({
        source_url: sourceUrl,
        data: JSON.stringify({ options, context: {} }),
      });

    const res = await fetch(apiUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        'X-Requested-With': 'XMLHttpRequest',
        'X-CSRFToken': csrfToken,
        'X-Pinterest-AppState': 'active',
        'X-Pinterest-Source-Url': sourceUrl,
        'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
        Cookie: cookieHeader,
        Accept: 'application/json, text/javascript, */*, q=0.01',
        Referer: 'https://www.pinterest.com/',
      },
    });

    if (!res.ok) {
      throw new Error(`Pinterest search HTTP ${res.status}`);
    }

    const json = await res.json();
    const results = json?.resource_response?.data?.results || [];
    for (const item of results) {
      if (item?.type && item.type !== 'pin') continue;
      const normalized = normalizeApiPin(item);
      if (normalized && !collected.has(normalized.id)) {
        collected.set(normalized.id, normalized);
      }
    }

    const nextBookmark = json?.resource_response?.bookmark;
    if (!nextBookmark || nextBookmark === '-end-' || nextBookmark === bookmark || results.length === 0) {
      break;
    }
    bookmark = nextBookmark;
  }

  return Array.from(collected.values()).slice(0, maxResults);
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractMeta(html, attrName, attrVal) {
  const re1 = new RegExp(`<meta[^>]+${attrName}=["']${attrVal}["'][^>]+content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attrName}=["']${attrVal}["']`, 'i');
  const m = html.match(re1) || html.match(re2);
  return m ? decodeHtmlEntities(m[1]) : '';
}

/**
 * Fetch pin details via pure HTTP HTML metadata parsing.
 */
async function getPinDetailsHttp(pinUrl, rawId) {
  const { cookieHeader } = await getPinterestSession().catch(() => ({ cookieHeader: '' }));
  const res = await fetch(pinUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
  });

  if (!res.ok) {
    throw new Error(`Pin page HTTP ${res.status}`);
  }

  const html = await res.text();
  const ogTitle = extractMeta(html, 'property', 'og:title');
  const ogDesc = extractMeta(html, 'property', 'og:description') || extractMeta(html, 'name', 'description');
  let ogImage = extractMeta(html, 'property', 'og:image');
  if (!ogImage) {
    const imgMatch =
      html.match(/https:\/\/i\.pinimg\.com\/originals\/[^"'\s\\<)]+/) ||
      html.match(/https:\/\/i\.pinimg\.com\/736x\/[^"'\s\\<)]+/);
    if (imgMatch) ogImage = imgMatch[0];
  }
  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);

  return {
    id: rawId,
    pin_url: canonicalMatch ? canonicalMatch[1] : pinUrl,
    title: ogTitle,
    description: ogDesc,
    source_url: '',
    domain: '',
    dominant_color: '',
    image_url: ogImage,
    thumbnail_url: ogImage,
    width: null,
    height: null,
    pinner: '',
    board: '',
  };
}

/**
 * Locate an installed Chromium-based browser (Edge or Chrome) for optional CDP fallback.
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

  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function launchCdpSession() {
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    throw new Error('No Edge or Chrome executable found for CDP fallback.');
  }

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

  const port = wsBrowserUrl.match(/:(\d+)\//)[1];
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
    try { ws.close(); } catch {}
    try { proc.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Emulation.setUserAgentOverride', { userAgent: USER_AGENT, acceptLanguage: 'en-US,en' });

  return { send, on, close };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function searchPinsCdp(query, maxResults) {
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

    for (let i = 0; i < 20; i++) {
      await sleep(500);
      await Promise.allSettled(pendingBodies.splice(0));
      if (collected.size > 0) break;
    }

    return Array.from(collected.values()).slice(0, maxResults);
  } finally {
    await cdp.close();
  }
}

/**
 * Search Pinterest pins by keyword (pure HTTP first, headless browser CDP fallback).
 */
async function searchPins(query, limit = 15) {
  const maxResults = Math.max(1, Math.min(Number(limit) || 15, 50));
  try {
    const httpPins = await searchPinsHttp(query, maxResults);
    if (httpPins.length > 0) return httpPins;
  } catch {
    // Fall back to browser CDP if HTTP search is blocked
  }
  return searchPinsCdp(query, maxResults);
}

/**
 * Fetch detailed metadata for a specific Pinterest pin URL or ID.
 */
async function getPinDetails(pinUrlOrId) {
  const idMatch = String(pinUrlOrId).match(/\/pin\/([^/?#]+)/);
  const rawId = idMatch ? idMatch[1] : String(pinUrlOrId).trim();
  const pinUrl = `https://www.pinterest.com/pin/${encodeURIComponent(rawId)}/`;

  return getPinDetailsHttp(pinUrl, rawId);
}

/**
 * Fetch an image URL and return its base64 payload and MIME type.
 */
async function fetchImageBase64(imageUrl) {
  const res = await fetch(imageUrl, {
    headers: { 'User-Agent': USER_AGENT, Referer: 'https://www.pinterest.com/' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch image (${res.status}): ${imageUrl}`);
  }
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const mimeType = contentType.split(';')[0].trim();
  const buf = Buffer.from(await res.arrayBuffer());
  return { data: buf.toString('base64'), mimeType, buffer: buf };
}

/**
 * Download an image URL (or Pinterest pin URL) to a local file or directory.
 */
async function downloadImageToFile(urlOrPin, outputPath) {
  let imageUrl = String(urlOrPin).trim();
  let pinId = '';

  if (/pinterest\.com\/pin\//i.test(imageUrl) || /^[a-zA-Z0-9_-]{8,}$/.test(imageUrl)) {
    const details = await getPinDetails(imageUrl);
    if (!details.image_url) {
      throw new Error(`Could not resolve image URL from pin: ${urlOrPin}`);
    }
    imageUrl = details.image_url;
    pinId = details.id;
  }

  const { buffer, mimeType } = await fetchImageBase64(imageUrl);
  const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';

  let destPath = path.resolve(outputPath);
  const isExistingDir = fs.existsSync(destPath) && fs.statSync(destPath).isDirectory();
  const looksLikeDir = outputPath.endsWith('/') || outputPath.endsWith('\\') || !path.extname(destPath);

  if (isExistingDir || looksLikeDir) {
    fs.mkdirSync(destPath, { recursive: true });
    const fileName = pinId ? `pinterest-${pinId.slice(0, 16)}.${ext}` : `pinterest-${Date.now()}.${ext}`;
    destPath = path.join(destPath, fileName);
  } else {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
  }

  fs.writeFileSync(destPath, buffer);
  return {
    saved_path: destPath,
    image_url: imageUrl,
    mime_type: mimeType,
    bytes: buffer.length,
  };
}

module.exports = { searchPins, getPinDetails, fetchImageBase64, downloadImageToFile };
