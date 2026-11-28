const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const sdkPath = path.join(rootDir, 'node_modules', '@modelcontextprotocol', 'sdk');

if (!fs.existsSync(sdkPath)) {
  console.error('Installing Pinterest MCP dependencies on first run...');
  execSync('npm install --omit=dev --no-audit --no-fund', {
    cwd: rootDir,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

require('./server.js');
