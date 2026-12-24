import { createMockTransport } from './mock-transport.js';

export function createMockTransportFor(adapter, mockContent, clock) {
  return createMockTransport({ script: adapter.createMockScript(mockContent), clock });
}
