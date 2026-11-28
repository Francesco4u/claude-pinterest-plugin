const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { searchPins, getPinDetails } = require('./pinterest');

const server = new McpServer({
  name: 'pinterest-research',
  version: '1.0.0',
});

server.registerTool(
  'search_pins',
  {
    title: 'Search Pinterest Pins',
    description:
      'Search Pinterest for pins matching a keyword or phrase. Returns pin URLs, high-resolution image URLs, dominant colors, and available titles/descriptions for design references and ideas.',
    inputSchema: {
      query: z.string().min(1).describe('Search keywords (e.g., "minimalist desk setup", "brutalist web design")'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(15)
        .describe('Maximum number of pins to return (1-50, default 15)'),
    },
  },
  async ({ query, limit }) => {
    try {
      const pins = await searchPins(query, limit);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                query,
                count: pins.length,
                pins,
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (err) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Failed to search Pinterest: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }
  }
);

server.registerTool(
  'get_pin_details',
  {
    title: 'Get Pinterest Pin Details',
    description:
      'Fetch full metadata (title, description, source link, high-resolution image URL, board, pinner) for a specific Pinterest pin URL or pin ID.',
    inputSchema: {
      pin: z.string().min(1).describe('Pinterest pin URL (e.g., https://www.pinterest.com/pin/123456/) or pin ID'),
    },
  },
  async ({ pin }) => {
    try {
      const details = await getPinDetails(pin);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(details, null, 2),
          },
        ],
      };
    } catch (err) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Failed to fetch pin details: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Pinterest Research MCP Server running on stdio');
}

main().catch((err) => {
  console.error('Fatal error in Pinterest MCP server:', err);
  process.exit(1);
});
