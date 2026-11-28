# Pinterest Research Plugin for Claude

Plugin Claude Code + MCP Server untuk mencari referensi, moodboard, dan ide visual dari Pinterest tanpa perlu API key resmi.

## Fitur

- **`search_pins`**: Cari pin berdasarkan keyword (`query`, `limit` 1–50). Mengembalikan URL pin, URL gambar resolusi tinggi (`originals`), thumbnail, dan warna dominan (`dominant_color`).
- **`get_pin_details`**: Ambil detail lengkap dari sebuah pin (judul, deskripsi, source link, pinner, board, gambar high-res).
- **Skill `pinterest-research`**: Panduan otomatis untuk Claude saat mencari referensi dan ide di Pinterest.

## Prasyarat

- Node.js >= 18
- Microsoft Edge atau Google Chrome terpasang di sistem (otomatis terdeteksi oleh Playwright), atau jalankan `npx playwright install chromium`.

## Instalasi

```bash
npm install
```

## Cara Pakai

### 1. Claude Code (Plugin)

Jalankan Claude Code dengan flag `--plugin-dir`:

```bash
claude --plugin-dir "C:\Users\Administrator\Downloads\pluginforclaude"
```

Atau install langsung sebagai local plugin di Claude Code.

### 2. Claude Desktop (MCP Server)

Tambahkan ke `%APPDATA%\Claude\claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "pinterest": {
      "command": "node",
      "args": ["C:\\Users\\Administrator\\Downloads\\pluginforclaude\\src\\server.js"]
    }
  }
}
```

Restart Claude Desktop setelah menyimpan konfigurasi.

### Opsional: Environment Variables

- `PINTEREST_COOKIE`: Isi dengan string cookie Pinterest jika ingin hasil pencarian menyertakan metadata akun terautentikasi.
- `BROWSER_EXECUTABLE_PATH`: Path manual ke executable browser jika tidak memakai Edge/Chrome default.
