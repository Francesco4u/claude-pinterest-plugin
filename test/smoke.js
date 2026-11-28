const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { searchPins, getPinDetails } = require('../src/pinterest');

async function testMcpHandshake() {
  return new Promise((resolve, reject) => {
    const serverPath = path.join(__dirname, '..', 'dist', 'server.cjs');
    const child = spawn(process.execPath, [serverPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error(`MCP handshake timed out. stderr: ${stderr}`));
    }, 10000);

    child.stdin.on('error', () => {});
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      const lines = stdout.split('\n').filter(Boolean);
      for (const line of lines) {
        try {
          const msg = JSON.parse(line);
          if (msg.id === 1) {
            child.stdin.write(
              JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'
            );
            child.stdin.write(
              JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n'
            );
          } else if (msg.id === 2) {
            clearTimeout(timeout);
            const tools = msg.result?.tools || [];
            assert.ok(tools.some((t) => t.name === 'search_pins'), 'search_pins tool missing');
            assert.ok(tools.some((t) => t.name === 'get_pin_details'), 'get_pin_details tool missing');
            child.stdin.end(() => {
              child.kill();
              resolve(tools.map((t) => t.name));
            });
          }
        } catch {
          // Wait for complete JSON line
        }
      }
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'smoke-test', version: '1.0.0' },
        },
      }) + '\n'
    );
  });
}

async function main() {
  console.log('1. Testing MCP stdio handshake & tools/list...');
  const toolNames = await testMcpHandshake();
  console.log('   Registered tools:', toolNames.join(', '));

  console.log('2. Testing searchPins("minimalist desk setup", 5)...');
  const pins = await searchPins('minimalist desk setup', 5);
  assert.equal(pins.length, 5, `Expected 5 pins, got ${pins.length}`);
  assert.ok(pins[0].pin_url.startsWith('https://www.pinterest.com/pin/'), 'Invalid pin_url');
  assert.ok(pins[0].image_url.startsWith('https://'), 'Invalid image_url');
  console.log('   Sample search result:', JSON.stringify(pins[0], null, 2));

  console.log('3. Testing getPinDetails on first pin...');
  const details = await getPinDetails(pins[0].pin_url);
  assert.ok(details.pin_url, 'Missing pin_url in details');
  assert.ok(details.image_url, 'Missing image_url in details');
  console.log('   Sample pin details:', JSON.stringify({
    id: details.id,
    title: details.title,
    description: details.description?.slice(0, 120),
    image_url: details.image_url,
  }, null, 2));

  console.log('All smoke tests passed!');
}

main().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
