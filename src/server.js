const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { searchPins, getPinDetails, fetchImageBase64, downloadImageToFile } = require('./pinterest');

const server = new Server(
  {
    name: 'pinterest-research',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'search_pins',
      description:
        'Search Pinterest for pins matching a keyword or phrase. Returns pin URLs, titles, descriptions, high-resolution image URLs, and dominant colors for design references and ideas.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search keywords (e.g., "minimalist desk setup", "brutalist web design")',
          },
          limit: {
            type: 'integer',
            description: 'Maximum number of pins to return (1-50, default 15)',
            default: 15,
            minimum: 1,
            maximum: 50,
          },
          include_images: {
            type: 'boolean',
            description: 'Set true to attach up to 4 pin thumbnail images so you can visually inspect them.',
            default: false,
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
    {
      name: 'get_pin_details',
      description:
        'Fetch metadata (title, description, high-resolution image URL) for a specific Pinterest pin URL or pin ID.',
      inputSchema: {
        type: 'object',
        properties: {
          pin: {
            type: 'string',
            description: 'Pinterest pin URL (e.g., https://www.pinterest.com/pin/123456/) or pin ID',
          },
        },
        required: ['pin'],
        additionalProperties: false,
      },
    },
    {
      name: 'download_pin_image',
      description:
        'Download a Pinterest image (from image_url or pin_url) to a local file path or directory so it can be used directly in a project.',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'Direct image_url (e.g., https://i.pinimg.com/originals/...) or Pinterest pin URL.',
          },
          output_path: {
            type: 'string',
            description: 'Destination file path (e.g., ./assets/ref.png) or directory path (e.g., ./assets/).',
          },
        },
        required: ['url', 'output_path'],
        additionalProperties: false,
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  if (name === 'search_pins') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Parameter "query" is required and must be a non-empty string.' }],
      };
    }
    const limit = typeof args.limit === 'number' ? args.limit : 15;
    const includeImages = Boolean(args.include_images);
    try {
      const pins = await searchPins(query, limit);
      const content = [
        {
          type: 'text',
          text: JSON.stringify({ query, count: pins.length, pins }, null, 2),
        },
      ];
      if (includeImages) {
        for (const p of pins.slice(0, 4)) {
          const imgUrl = p.thumbnail_url || p.image_url;
          if (!imgUrl) continue;
          try {
            const { data, mimeType } = await fetchImageBase64(imgUrl);
            content.push({ type: 'image', data, mimeType });
          } catch {
            // Skip failed image fetches
          }
        }
      }
      return { content };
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

  if (name === 'get_pin_details') {
    const pin = typeof args.pin === 'string' ? args.pin.trim() : '';
    if (!pin) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Parameter "pin" is required and must be a non-empty string.' }],
      };
    }
    try {
      const details = await getPinDetails(pin);
      return {
        content: [{ type: 'text', text: JSON.stringify(details, null, 2) }],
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

  if (name === 'download_pin_image') {
    const url = typeof args.url === 'string' ? args.url.trim() : '';
    const outputPath = typeof args.output_path === 'string' ? args.output_path.trim() : '';
    if (!url || !outputPath) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Parameters "url" and "output_path" are both required.' }],
      };
    }
    try {
      const result = await downloadImageToFile(url, outputPath);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Failed to download image: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `Unknown tool: ${name}` }],
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Pinterest Research MCP Server running on stdio');
}

main().catch((err) => {
  console.error('Fatal error in Pinterest MCP server:', err);
  process.exit(1);
});
