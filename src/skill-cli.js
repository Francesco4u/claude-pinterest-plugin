const { searchPins, getPinDetails } = require('./pinterest');

async function main() {
  const [, , cmd, ...rest] = process.argv;

  if (cmd === 'search') {
    const maybeLimit = Number(rest[rest.length - 1]);
    const hasLimit = rest.length > 1 && Number.isInteger(maybeLimit) && maybeLimit > 0;
    const limit = hasLimit ? maybeLimit : 15;
    const query = (hasLimit ? rest.slice(0, -1) : rest).join(' ').trim();
    if (!query) {
      console.error('Usage: node pinterest.js search "<query>" [limit]');
      process.exit(1);
    }
    const pins = await searchPins(query, limit);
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

  console.error('Usage:\n  node pinterest.js search "<query>" [limit]\n  node pinterest.js pin "<pin_url_or_id>"');
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
