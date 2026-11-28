---
name: pinterest-research
description: Search Pinterest for visual references, moodboards, design inspiration, UI/UX layouts, and creative ideas using the bundled Pinterest MCP tools.
---

# Pinterest Research Skill

Use the `pinterest` MCP server tools (`search_pins` and `get_pin_details`) whenever the user wants visual references, design inspiration, layout ideas, color palettes, or moodboards from Pinterest.

## Workflow

1. **Formulate focused queries**: Translate broad requests into 2–3 targeted Pinterest search queries (e.g., `"japanese minimalist living room"`, `"cyberpunk ui dashboard"`, `"editorial typography poster"`).
2. **Search pins**: Call `search_pins` with `query` and an appropriate `limit` (default 15).
3. **Inspect promising pins**: Unauthenticated Pinterest search results often omit full descriptions or source links. For the most relevant pins, call `get_pin_details` with the `pin_url` to retrieve full titles, descriptions, and source links.
4. **Present clearly**: Group findings by theme or aesthetic, include clickable `pin_url`, `image_url`, and `dominant_color` (useful for color palettes), and summarize the key visual patterns or ideas.
