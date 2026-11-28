const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { searchPins, getPinDetails, fetchImageBase64, downloadImageToFile } = require('./pinterest');

async function main() {
  const [, , cmd, ...rest] = process.argv;

  if (cmd === 'search') {
    const withImages = rest.includes('--download');
    const cleanArgs = rest.filter((a) => a !== '--download');
    const maybeLimit = Number(cleanArgs[cleanArgs.length - 1]);
    const hasLimit = cleanArgs.length > 1 && Number.isInteger(maybeLimit) && maybeLimit > 0;
    const limit = hasLimit ? maybeLimit : 15;
    const query = (hasLimit ? cleanArgs.slice(0, -1) : cleanArgs).join(' ').trim();
    if (!query) {
      console.error('Usage: node pinterest.js search "<query>" [limit] [--download]');
      process.exit(1);
    }

    const pins = await searchPins(query, limit);
    if (withImages && pins.length > 0) {
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinterest-imgs-'));
      for (let i = 0; i < Math.min(pins.length, 6); i++) {
        const p = pins[i];
        const url = p.thumbnail_url || p.image_url;
        if (!url) continue;
        try {
          const { buffer, mimeType } = await fetchImageBase64(url);
          const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
          const filePath = path.join(outDir, `pin-${i + 1}.${ext}`);
          fs.writeFileSync(filePath, buffer);
          p.local_image_path = filePath;
        } catch {
          // Skip failed image downloads
        }
      }
    }

    console.log(JSON.stringify({ query, count: pins.length, pins }, null, 2));
    return;
  }

  if (cmd === 'pin') {
    const target = rest[0];
    if (!target) {
      console.error('Usage: node pinterest.js pin "<pin_url_or_id>"');
      process.exit(1);
    }
    const details = await getPinDetails(target);
    console.log(JSON.stringify(details, null, 2));
    return;
  }

  if (cmd === 'download') {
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
