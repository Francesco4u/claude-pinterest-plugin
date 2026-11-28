#!/usr/bin/env node
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};

// src/pinterest.js
var require_pinterest = __commonJS({
  "src/pinterest.js"(exports2, module2) {
    var fs2 = require("node:fs");
    var os2 = require("node:os");
    var path2 = require("node:path");
    var { spawn } = require("node:child_process");
    var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    function normalizeApiPin(pin) {
      if (!pin || !pin.id) return null;
      const orig = pin.images?.orig || pin.images?.["736x"] || pin.images?.["474x"];
      const thumb = pin.images?.["236x"] || pin.images?.["474x"] || orig;
      if (!orig?.url) return null;
      return {
        id: String(pin.id),
        pin_url: `https://www.pinterest.com/pin/${pin.id}/`,
        title: pin.grid_title || pin.title || pin.auto_alt_text || "",
        description: pin.description || "",
        source_url: pin.link || "",
        domain: pin.domain || "",
        dominant_color: pin.dominant_color || "",
        image_url: orig.url,
        thumbnail_url: thumb?.url || orig.url,
        width: orig.width || null,
        height: orig.height || null,
        pinner: pin.pinner?.username || "",
        board: pin.board?.name || ""
      };
    }
    async function getPinterestSession() {
      const res = await fetch("https://www.pinterest.com/", {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        }
      });
      const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
      const cookieMap = /* @__PURE__ */ new Map();
      for (const raw of setCookies) {
        const pair = raw.split(";")[0];
        const idx = pair.indexOf("=");
        if (idx > 0) cookieMap.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
      }
      if (process.env.PINTEREST_COOKIE) {
        for (const pair of process.env.PINTEREST_COOKIE.split(";")) {
          const idx = pair.indexOf("=");
          if (idx > 0) cookieMap.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
        }
      }
      const csrfToken = cookieMap.get("csrftoken") || "";
      const cookieHeader = Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
      return { csrfToken, cookieHeader };
    }
    async function searchPinsHttp(query, maxResults) {
      const { csrfToken, cookieHeader } = await getPinterestSession();
      if (!csrfToken) {
        throw new Error("Could not obtain Pinterest CSRF token");
      }
      const collected = /* @__PURE__ */ new Map();
      let bookmark = null;
      const sourceUrl = `/search/pins/?q=${encodeURIComponent(query)}`;
      for (let page = 0; page < 4 && collected.size < maxResults; page++) {
        const options = {
          query,
          scope: "pins",
          auto_correction_disabled: false,
          page_size: 25
        };
        if (bookmark) {
          options.bookmarks = [bookmark];
        }
        const apiUrl = "https://www.pinterest.com/resource/BaseSearchResource/get/?" + new URLSearchParams({
          source_url: sourceUrl,
          data: JSON.stringify({ options, context: {} })
        });
        const res = await fetch(apiUrl, {
          headers: {
            "User-Agent": USER_AGENT,
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRFToken": csrfToken,
            "X-Pinterest-AppState": "active",
            "X-Pinterest-Source-Url": sourceUrl,
            "X-Pinterest-PWS-Handler": "www/search/[scope].js",
            Cookie: cookieHeader,
            Accept: "application/json, text/javascript, */*, q=0.01",
            Referer: "https://www.pinterest.com/"
          }
        });
        if (!res.ok) {
          throw new Error(`Pinterest search HTTP ${res.status}`);
        }
        const json = await res.json();
        const results = json?.resource_response?.data?.results || [];
        for (const item of results) {
          if (item?.type && item.type !== "pin") continue;
          const normalized = normalizeApiPin(item);
          if (normalized && !collected.has(normalized.id)) {
            collected.set(normalized.id, normalized);
          }
        }
        const nextBookmark = json?.resource_response?.bookmark;
        if (!nextBookmark || nextBookmark === "-end-" || nextBookmark === bookmark || results.length === 0) {
          break;
        }
        bookmark = nextBookmark;
      }
      return Array.from(collected.values()).slice(0, maxResults);
    }
    function decodeHtmlEntities(str) {
      return String(str || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    }
    function extractMeta(html, attrName, attrVal) {
      const re1 = new RegExp(`<meta[^>]+${attrName}=["']${attrVal}["'][^>]+content=["']([^"']*)["']`, "i");
      const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attrName}=["']${attrVal}["']`, "i");
      const m = html.match(re1) || html.match(re2);
      return m ? decodeHtmlEntities(m[1]) : "";
    }
    async function getPinDetailsHttp(pinUrl, rawId) {
      const { cookieHeader } = await getPinterestSession().catch(() => ({ cookieHeader: "" }));
      const res = await fetch(pinUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          ...cookieHeader ? { Cookie: cookieHeader } : {}
        }
      });
      if (!res.ok) {
        throw new Error(`Pin page HTTP ${res.status}`);
      }
      const html = await res.text();
      const ogTitle = extractMeta(html, "property", "og:title");
      const ogDesc = extractMeta(html, "property", "og:description") || extractMeta(html, "name", "description");
      let ogImage = extractMeta(html, "property", "og:image");
      if (!ogImage) {
        const imgMatch = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^"'\s\\<)]+/) || html.match(/https:\/\/i\.pinimg\.com\/736x\/[^"'\s\\<)]+/);
        if (imgMatch) ogImage = imgMatch[0];
      }
      const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
      return {
        id: rawId,
        pin_url: canonicalMatch ? canonicalMatch[1] : pinUrl,
        title: ogTitle,
        description: ogDesc,
        source_url: "",
        domain: "",
        dominant_color: "",
        image_url: ogImage,
        thumbnail_url: ogImage,
        width: null,
        height: null,
        pinner: "",
        board: ""
      };
    }
    function findBrowserExecutable() {
      if (process.env.BROWSER_EXECUTABLE_PATH && fs2.existsSync(process.env.BROWSER_EXECUTABLE_PATH)) {
        return process.env.BROWSER_EXECUTABLE_PATH;
      }
      const candidates = process.platform === "win32" ? [
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        path2.join(os2.homedir(), "AppData\\Local\\Google\\Chrome\\Application\\chrome.exe")
      ] : process.platform === "darwin" ? [
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      ] : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];
      return candidates.find((p) => fs2.existsSync(p)) || null;
    }
    async function launchCdpSession() {
      const executablePath = findBrowserExecutable();
      if (!executablePath) {
        throw new Error("No Edge or Chrome executable found for CDP fallback.");
      }
      const userDataDir = fs2.mkdtempSync(path2.join(os2.tmpdir(), "pinterest-cdp-"));
      const proc = spawn(
        executablePath,
        [
          "--headless=new",
          "--disable-gpu",
          "--no-first-run",
          "--no-default-browser-check",
          "--remote-debugging-port=0",
          `--user-data-dir=${userDataDir}`,
          "about:blank"
        ],
        { stdio: ["ignore", "ignore", "pipe"] }
      );
      const wsBrowserUrl = await new Promise((resolve, reject) => {
        let stderr = "";
        const timer = setTimeout(() => {
          proc.kill();
          reject(new Error(`Timed out waiting for browser DevTools port. stderr: ${stderr}`));
        }, 15e3);
        proc.stderr.on("data", (chunk) => {
          stderr += chunk.toString();
          const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
          if (m) {
            clearTimeout(timer);
            resolve(m[1]);
          }
        });
        proc.on("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`Browser exited early with code ${code}: ${stderr}`));
        });
      });
      const port = wsBrowserUrl.match(/:(\d+)\//)[1];
      const targetsRes = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await targetsRes.json();
      const pageTarget = targets.find((t) => t.type === "page") || targets[0];
      if (!pageTarget?.webSocketDebuggerUrl) {
        proc.kill();
        throw new Error("No page target found in browser DevTools.");
      }
      const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.addEventListener("open", resolve, { once: true });
        ws.addEventListener("error", (e) => reject(new Error(`WebSocket error: ${e.message || e}`)), {
          once: true
        });
      });
      let nextId = 1;
      const pending = /* @__PURE__ */ new Map();
      const listeners = /* @__PURE__ */ new Map();
      ws.addEventListener("message", (event) => {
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
        } catch {
        }
        try {
          proc.kill();
        } catch {
        }
        try {
          fs2.rmSync(userDataDir, { recursive: true, force: true });
        } catch {
        }
      }
      await send("Page.enable");
      await send("Network.enable");
      await send("Runtime.enable");
      await send("Emulation.setUserAgentOverride", { userAgent: USER_AGENT, acceptLanguage: "en-US,en" });
      return { send, on, close };
    }
    function sleep(ms) {
      return new Promise((r) => setTimeout(r, ms));
    }
    async function searchPinsCdp(query, maxResults) {
      const cdp = await launchCdpSession();
      try {
        const collected = /* @__PURE__ */ new Map();
        const matchingRequestIds = /* @__PURE__ */ new Set();
        const pendingBodies = [];
        cdp.on("Network.responseReceived", (params) => {
          if (params.response?.url?.includes("BaseSearchResource/get")) {
            matchingRequestIds.add(params.requestId);
          }
        });
        cdp.on("Network.loadingFinished", (params) => {
          if (!matchingRequestIds.has(params.requestId)) return;
          matchingRequestIds.delete(params.requestId);
          const p = cdp.send("Network.getResponseBody", { requestId: params.requestId }).then((res) => {
            const text = res.base64Encoded ? Buffer.from(res.body, "base64").toString("utf8") : res.body;
            const json = JSON.parse(text);
            const results = json?.resource_response?.data?.results || [];
            for (const item of results) {
              if (item?.type && item.type !== "pin") continue;
              const normalized = normalizeApiPin(item);
              if (normalized && !collected.has(normalized.id)) {
                collected.set(normalized.id, normalized);
              }
            }
          }).catch(() => {
          });
          pendingBodies.push(p);
        });
        const searchUrl = `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}`;
        await cdp.send("Page.navigate", { url: searchUrl });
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
    async function searchPins2(query, limit = 15) {
      const maxResults = Math.max(1, Math.min(Number(limit) || 15, 50));
      try {
        const httpPins = await searchPinsHttp(query, maxResults);
        if (httpPins.length > 0) return httpPins;
      } catch {
      }
      return searchPinsCdp(query, maxResults);
    }
    async function getPinDetails2(pinUrlOrId) {
      const idMatch = String(pinUrlOrId).match(/\/pin\/([^/?#]+)/);
      const rawId = idMatch ? idMatch[1] : String(pinUrlOrId).trim();
      const pinUrl = `https://www.pinterest.com/pin/${encodeURIComponent(rawId)}/`;
      return getPinDetailsHttp(pinUrl, rawId);
    }
    async function fetchImageBase642(imageUrl) {
      const res = await fetch(imageUrl, {
        headers: { "User-Agent": USER_AGENT, Referer: "https://www.pinterest.com/" }
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch image (${res.status}): ${imageUrl}`);
      }
      const contentType = res.headers.get("content-type") || "image/jpeg";
      const mimeType = contentType.split(";")[0].trim();
      const buf = Buffer.from(await res.arrayBuffer());
      return { data: buf.toString("base64"), mimeType, buffer: buf };
    }
    async function downloadImageToFile2(urlOrPin, outputPath) {
      let imageUrl = String(urlOrPin).trim();
      let pinId = "";
      if (/pinterest\.com\/pin\//i.test(imageUrl) || /^[a-zA-Z0-9_-]{8,}$/.test(imageUrl)) {
        const details = await getPinDetails2(imageUrl);
        if (!details.image_url) {
          throw new Error(`Could not resolve image URL from pin: ${urlOrPin}`);
        }
        imageUrl = details.image_url;
        pinId = details.id;
      }
      const { buffer, mimeType } = await fetchImageBase642(imageUrl);
      const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
      let destPath = path2.resolve(outputPath);
      const isExistingDir = fs2.existsSync(destPath) && fs2.statSync(destPath).isDirectory();
      const looksLikeDir = outputPath.endsWith("/") || outputPath.endsWith("\\") || !path2.extname(destPath);
      if (isExistingDir || looksLikeDir) {
        fs2.mkdirSync(destPath, { recursive: true });
        const fileName = pinId ? `pinterest-${pinId.slice(0, 16)}.${ext}` : `pinterest-${Date.now()}.${ext}`;
        destPath = path2.join(destPath, fileName);
      } else {
        fs2.mkdirSync(path2.dirname(destPath), { recursive: true });
      }
      fs2.writeFileSync(destPath, buffer);
      return {
        saved_path: destPath,
        image_url: imageUrl,
        mime_type: mimeType,
        bytes: buffer.length
      };
    }
    module2.exports = { searchPins: searchPins2, getPinDetails: getPinDetails2, fetchImageBase64: fetchImageBase642, downloadImageToFile: downloadImageToFile2 };
  }
});

// src/skill-cli.js
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var { searchPins, getPinDetails, fetchImageBase64, downloadImageToFile } = require_pinterest();
async function main() {
  const [, , cmd, ...rest] = process.argv;
  if (cmd === "search") {
    const withImages = rest.includes("--download");
    const cleanArgs = rest.filter((a) => a !== "--download");
    const maybeLimit = Number(cleanArgs[cleanArgs.length - 1]);
    const hasLimit = cleanArgs.length > 1 && Number.isInteger(maybeLimit) && maybeLimit > 0;
    const limit = hasLimit ? maybeLimit : 15;
    const query = (hasLimit ? cleanArgs.slice(0, -1) : cleanArgs).join(" ").trim();
    if (!query) {
      console.error('Usage: node pinterest.js search "<query>" [limit] [--download]');
      process.exit(1);
    }
    const pins = await searchPins(query, limit);
    if (withImages && pins.length > 0) {
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "pinterest-imgs-"));
      for (let i = 0; i < Math.min(pins.length, 6); i++) {
        const p = pins[i];
        const url = p.thumbnail_url || p.image_url;
        if (!url) continue;
        try {
          const { buffer, mimeType } = await fetchImageBase64(url);
          const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
          const filePath = path.join(outDir, `pin-${i + 1}.${ext}`);
          fs.writeFileSync(filePath, buffer);
          p.local_image_path = filePath;
        } catch {
        }
      }
    }
    console.log(JSON.stringify({ query, count: pins.length, pins }, null, 2));
    return;
  }
  if (cmd === "pin") {
    const target = rest[0];
    if (!target) {
      console.error('Usage: node pinterest.js pin "<pin_url_or_id>"');
      process.exit(1);
    }
    const details = await getPinDetails(target);
    console.log(JSON.stringify(details, null, 2));
    return;
  }
  if (cmd === "download") {
    const [url, outputPath] = rest;
    if (!url || !outputPath) {
      console.error('Usage: node pinterest.js download "<image_or_pin_url>" "<output_path>"');
      process.exit(1);
    }
    const result = await downloadImageToFile(url, outputPath);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.error(
    'Usage:\n  node pinterest.js search "<query>" [limit] [--download]\n  node pinterest.js pin "<pin_url_or_id>"'
  );
  process.exit(1);
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
