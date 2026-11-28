---
name: pinterest-research
description: Search Pinterest for visual references, moodboards, design inspiration, UI/UX layouts, and creative ideas, including visual image inspection.
---

# Pinterest Research Skill

Use this skill whenever the user wants visual references, design inspiration, layout ideas, color palettes, or moodboards from Pinterest.

## How to Run Searches

1. **Try MCP tools first** if available (`search_pins`, `get_pin_details`). Pass `include_images: true` to `search_pins` when you want to visually inspect the top 4 pin thumbnails.
2. **If MCP tools are not available (`No matching tools found`)**, run the bundled zero-dependency Node CLI script located in this skill (`scripts/pinterest.js` relative to this skill folder):
   - Search pins (metadata + URLs):
     ```bash
     node "<skill_dir>/scripts/pinterest.js" search "<query>" 15
     ```
   - Search pins AND download top 6 thumbnails locally so you can inspect them visually with your file/image viewer tool:
     ```bash
     node "<skill_dir>/scripts/pinterest.js" search "<query>" 10 --download
     ```
     Each downloaded pin includes `local_image_path` which you can read/view to see the actual image.
   - Get pin details:
     ```bash
     node "<skill_dir>/scripts/pinterest.js" pin "<pin_url_or_id>"
     ```
   Replace `<skill_dir>` with the directory containing this `SKILL.md` file.

## Workflow

1. **Formulate focused queries**: Translate broad requests into 1–3 targeted Pinterest search queries (e.g., `"japanese minimalist living room"`, `"cyberpunk ui dashboard"`, `"editorial typography poster"`).
2. **Fetch & inspect**: Use `--download` (or `include_images: true`) whenever visual critique, layout analysis, or color/style matching is needed.
3. **Present clearly**: Group findings by theme or aesthetic, include clickable `pin_url`, `image_url`, `title`, `description`, and `dominant_color`, and summarize the key visual patterns or ideas.
