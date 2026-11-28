# Pinterest Research Plugin & MCP Server for Claude

Zero-dependency Claude plugin & MCP server to search Pinterest, inspect pin details, and visually analyze reference images — **no Pinterest API key required**.

Works across **Claude Code**, **Claude Desktop (Chat)**, and **Claude Cowork**.

## Tools & Capabilities

- **`search_pins(query, limit, include_images)`**: Search Pinterest pins by keyword (1–50 results) returning `pin_url`, `image_url` (`originals`), `thumbnail_url`, `title`, `description`, `dominant_color`, `board`, and `pinner`. Set `include_images: true` to attach up to 4 pin thumbnails as image blocks for visual inspection.
- **`get_pin_details(pin)`**: Fetch metadata for a specific pin URL or ID.
- **Skill `pinterest-research`**: Includes a standalone 16 KB CLI fallback (`skills/pinterest-research/scripts/pinterest.js` with `--download`) for Cowork / skill-only environments.

---

## Installation (For Anyone)

### Option 1: Claude Desktop (Chat) — 1-line via `npx` (Recommended)

Add this to `claude_desktop_config.json`:
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "pinterest": {
      "command": "npx",
      "args": ["-y", "github:Francesco4u/claude-pinterest-plugin"]
    }
  }
}
```

Restart Claude Desktop (fully Quit from tray/menu bar, then reopen).

### Option 2: Claude Code / Cowork — Plugin Marketplace

1. Open **Plugins → Add marketplace** (or run `/plugin marketplace add Francesco4u/claude-pinterest-plugin` in Claude Code).
2. Paste `Francesco4u/claude-pinterest-plugin` and click **Sync**.
3. Install **pinterest-research**.

### Option 3: Local Clone

```bash
git clone https://github.com/Francesco4u/claude-pinterest-plugin.git
```

Then point Claude Desktop or Claude Code to `dist/server.cjs`:

```bash
claude --plugin-dir ./claude-pinterest-plugin
```

## Optional Environment Variables

- `PINTEREST_COOKIE`: Pinterest session cookie string if you want authenticated search results.
- `BROWSER_EXECUTABLE_PATH`: Custom Edge/Chrome binary path if the optional CDP fallback is ever triggered.
