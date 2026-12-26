import { createSampleTools } from '../lib/sample-tools.js';
import { createMcpProxy } from '../mcp-proxy.js';

const SAMPLE_TOOLS_ID = 'sample';
const BAD_ARGUMENTS = 'The arguments of this tool call were not a JSON object.';

export function createToolShelf({ translate, toolSetup, onChange, onCall }) {
  const undecided = new Map();
  const proxy = createMcpProxy({
    setup: toolSetup,
    approve: ({ callId }) => new Promise((resolve) => {
      undecided.set(callId, resolve);
    }),
  });

  function sourceOf(sourceId) {
    return proxy.sources().find((source) => source.id === sourceId) ?? null;
  }

  function offered({ connectionMode }) {
    const usable = (tool) => connectionMode === 'live' || sourceOf(tool.sourceId)?.kind === 'local';
    return proxy.tools().filter(usable);
  }

  function noteCall(call) {
    if (call.waitingFor !== 'approval') undecided.delete(call.callId);
    onCall({ ...call, sourceLabel: sourceOf(call.sourceId)?.label ?? '' });
  }

  function decide(callId, decision) {
    undecided.get(callId)?.(decision);
  }

  async function run({ callId, name, args, argsText }, answer) {
    if (argsText !== undefined) {
      answer(callId, { output: BAD_ARGUMENTS, isError: true });
      return;
    }
    answer(callId, await proxy.call(name, args, { callId }));
  }

  function handle(event, answer) {
    if (event.type === 'tool.call') run(event, answer);
    if (event.type === 'tool.cancel') event.callIds.forEach(proxy.cancel);
  }

  proxy.addTools(SAMPLE_TOOLS_ID, createSampleTools(), { label: translate('tools.sample'), approval: 'hint', enabled: false });
  proxy.on('change', onChange);
  proxy.on('call', noteCall);

  return {
    sources: proxy.sources,
    offered,
    setEnabled: (sourceId, enabled) => proxy.setSource(sourceId, { enabled }),
    handle,
    decide,
    endSession: proxy.endSession,
    getSetup: proxy.getSetup,
    applySetup: proxy.applySetup,
    destroy: proxy.destroy,
  };
}
