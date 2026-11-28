---
name: pinterest-research
description: Search Pinterest for visual references, moodboards, design inspiration, UI/UX layouts, and creative ideas, including visual image inspection.
---

# Pinterest Research Skill

Use this skill whenever the user wants visual references, design inspiration, layout ideas, color palettes, or moodboards from Pinterest.

## How to Run Searches

1. **Try MCP tools first** if available (`search_pins`, `get_pin_details`, `download_pin_image`). Pass `include_images: true` to `search_pins` when you want to visually inspect the top 4 pin thumbnails, or call `download_pin_image` to save a full-resolution image directly into a project folder.
2. **If MCP tools are not available (`No matching tools found`)**, run the bundled zero-dependency Node CLI script located in this plugin (`scripts/pinterest.js` relative to this skill folder):
   - Search pins (metadata + URLs):
     ```bash
     node "<skill_dir>/scripts/pinterest.js" search "<query>" 15
     ```
   - Search pins AND download top 6 thumbnails locally so you can inspect them visually with your file/image viewer tool:
     ```bash
     node "<skill_dir>/scripts/pinterest.js" search "<query>" 10 --download
     ```
     Each downloaded pin includes `local_image_path` which you can read/view to see the actual image.
   - Download a specific full-resolution image to a target file or folder:
     ```bash
     node "<skill_dir>/scripts/pinterest.js" download "<image_or_pin_url>" "<output_path>"
     ```
   - Get pin details:
     ```bash
     node "<skill_dir>/scripts/pinterest.js" pin "<pin_url_or_id>"
     ```
   Replace `<skill_dir>` with the directory containing this `SKILL.md` file.

## Workflow

1. **Formulate focused queries**: Translate broad requests into 1–3 targeted Pinterest search queries (e.g., `"japanese minimalist living room"`, `"cyberpunk ui dashboard"`, `"editorial typography poster"`).
2. **Fetch & inspect**: Use `--download` (or `include_images: true`) whenever visual critique, layout analysis, or color/style matching is needed.
3. **Present clearly**: Group findings by theme or aesthetic, include clickable `pin_url`, `image_url`, `title`, `description`, and `dominant_color`, and summarize the key visual patterns or ideas.
