---
name: pinterest-research
description: Search Pinterest for visual references, moodboards, design inspiration, UI/UX layouts, and creative ideas.
---

# Pinterest Research Skill

Use this skill whenever the user wants visual references, design inspiration, layout ideas, color palettes, or moodboards from Pinterest.

## How to Run Searches

1. **Try MCP tools first** if available in your toolset (`search_pins` and `get_pin_details`).
2. **If MCP tools are not available (`No matching tools found`)**, run the bundled zero-dependency Node CLI script located in this plugin (`scripts/pinterest.js` relative to this skill folder):
   - Search pins:
     ```bash
     node "<skill_dir>/scripts/pinterest.js" search "<query>" 15
     ```
   - Get pin details:
     ```bash
     node "<skill_dir>/scripts/pinterest.js" pin "<pin_url_or_id>"
     ```
   Replace `<skill_dir>` with the directory containing this `SKILL.md` file.

## Workflow

1. **Formulate focused queries**: Translate broad requests into 1–3 targeted Pinterest search queries (e.g., `"japanese minimalist living room"`, `"cyberpunk ui dashboard"`, `"editorial typography poster"`).
2. **Fetch pins**: Use `search_pins` (or `scripts/pinterest.js search`) with `limit` 10–20.
3. **Present clearly**: Group findings by theme or aesthetic, include clickable `pin_url`, `image_url`, `title`, `description`, and `dominant_color` (useful for color palettes), and summarize the key visual patterns or ideas.
