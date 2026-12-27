import { createServer } from 'node:http';

const PROTOCOL_VERSION = '2025-11-25';
const METHOD_NOT_FOUND = -32601;
const ORDER_SCHEMA = { type: 'object', properties: { order_id: { type: 'string', description: 'The number of the order.' } }, required: ['order_id'] };

export const ORDER_TOOLS = [
  {
    name: 'order_status',
    description: 'Looks up when an order is delivered.',
    inputSchema: ORDER_SCHEMA,
    annotations: { readOnlyHint: true },
    run: ({ order_id: orderId }) => ({ order_id: orderId, status: 'on the way', arrives: 'Friday', carrier: 'Blue Whale' }),
  },
  {
    name: 'order_invoice',
    description: 'Gets the invoice of an order.',
    inputSchema: ORDER_SCHEMA,
    annotations: { readOnlyHint: true },
    run: () => {
      throw new Error('The invoice service is closed.');
    },
  },
];

function callTool(tools, { name, arguments: args = {} }) {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(tools.find((tool) => tool.name === name).run(args)) }] };
  } catch (error) {
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
}

function answerTo({ method, params }, tools) {
  if (method === 'initialize')
    return { result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: 'orders', version: '1.0.0' } } };
  if (method === 'tools/list') return { result: { tools: tools.map(({ run, ...tool }) => tool) } };
  if (method === 'tools/call') return { result: callTool(tools, params) };
  return { error: { code: METHOD_NOT_FOUND, message: 'Method not found' } };
}

async function readBody(request) {
  const pieces = [];
  for await (const piece of request) pieces.push(piece);
  return Buffer.concat(pieces).toString();
}

export function createLocalMcpServer({ tools = ORDER_TOOLS, token = null } = {}) {
  const received = [];
  const server = createServer(async (request, response) => {
    const sharingHeaders = {
      'access-control-allow-origin': request.headers.origin ?? '*',
      'access-control-allow-headers': request.headers['access-control-request-headers'] ?? '*',
      'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS',
    };
    if (request.method === 'OPTIONS') {
      response.writeHead(204, sharingHeaders).end();
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, sharingHeaders).end();
      return;
    }
    if (token && request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401, sharingHeaders).end();
      return;
    }
    const message = JSON.parse(await readBody(request));
    received.push(message);
    if (message.id === undefined) {
      response.writeHead(202, sharingHeaders).end();
      return;
    }
    response.writeHead(200, { ...sharingHeaders, 'content-type': 'application/json' });
    response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...answerTo(message, tools) }));
  });
  return { server, received };
}
