import { systemClock } from '../lib/clock.js';
import { createSampleTools } from '../lib/sample-tools.js';
import { createSpokenApproval } from '../lib/spoken-approval.js';
import { createMcpProxy } from '../mcp-proxy.js';
import { createServerScreen } from './server-screen.js';

const loadBundledInspector = () => import('./inspector.js');
const SAMPLE_TOOLS_ID = 'sample';
const PAGE_TOOLS_ID = 'page';
const BAD_ARGUMENTS = 'The arguments of this tool call were not a JSON object.';

function readPageTools(candidates) {
  return (Array.isArray(candidates) ? candidates : [])
    .filter((tool) => typeof tool?.run === 'function')
    .map((tool) => ({ ...tool, approval: tool.approval ?? (tool.annotations?.destructiveHint === true ? 'ask' : undefined) }));
}

export function createToolShelf({
  translate,
  toolSetup,
  pageTools,
  mcpServers,
  acceptsServers = true,
  hasSampleTools = true,
  screen,
  clientInfo,
  loadInspector = loadBundledInspector,
  clock = systemClock,
  isTalking = () => false,
  hasLiveModel = isTalking,
  onSay = () => {},
  onChange,
  onCall,
}) {
  const undecided = new Map();
  const madeCalls = new Map();
  const approvals = new Map();
  let isTellingDecision = false;
  const proxy = createMcpProxy({
    setup: toolSetup,
    servers: mcpServers,
    acceptsServers,
    loadInspector,
    clientInfo,
    approve: decideOn,
  });

  const spoken = createSpokenApproval({ clock, onClose: showAgain });
  const servers = createServerScreen({ proxy, ...screen });

  function sourceOf(sourceId) {
    return proxy.sources().find((source) => source.id === sourceId) ?? null;
  }

  function offered({ connectionMode }) {
    const usable = (tool) => connectionMode === 'live' || sourceOf(tool.sourceId)?.kind === 'local';
    return proxy.tools().filter(usable);
  }

  function noteApproval(callId, change) {
    approvals.set(callId, { ...approvals.get(callId), ...change });
  }

  function waitForButton(call) {
    return new Promise((resolve) => {
      undecided.set(call.callId, { call, resolve });
    });
  }

  function takeAnswer({ callId }, { decision, words }) {
    noteApproval(callId, { allowedWords: words ?? null });
    return decision;
  }

  function askByButton(call, isButtonOnly) {
    noteApproval(call.callId, { approvalBy: isButtonOnly ? 'button' : null });
    showAgain(call.callId);
    return waitForButton(call);
  }

  function decideOn(madeCall, { tool }) {
    const call = { ...madeCall, tool };
    const isButtonOnly = tool.annotations.destructiveHint === true;
    const isModelAsking = isTalking() || (isButtonOnly && hasLiveModel());
    if (!isModelAsking) return askByButton(call, isButtonOnly);
    const answer = spoken.answerTo(call);
    if (answer) return takeAnswer(call, answer);
    if (!spoken.isAsked(call)) {
      noteApproval(call.callId, { approvalBy: isButtonOnly ? 'button' : 'voice' });
      spoken.ask(call, { isButtonOnly });
      return isButtonOnly ? 'laterOnScreen' : 'later';
    }
    const isReplyComing = spoken.whenAnswered(call, (lateAnswer) => undecided.get(call.callId)?.resolve(takeAnswer(call, lateAnswer)));
    if (isReplyComing) return waitForButton(call);
    spoken.drop(call);
    return askByButton(call, isButtonOnly);
  }

  function showAgain(callId) {
    if (madeCalls.has(callId)) noteCall(madeCalls.get(callId));
  }

  function noteCall(call) {
    const { callId, sourceId } = call;
    if (call.waitingFor !== 'approval') undecided.delete(callId);
    const source = sourceOf(sourceId);
    madeCalls.set(callId, call);
    onCall({
      ...call,
      ...approvals.get(callId),
      isQuestionOpen: spoken.isOpen(callId),
      sourceLabel: source?.label ?? '',
      isServerTool: source?.kind === 'mcp',
    });
  }

  function openCall(callId) {
    const { sourceId, toolName, args } = madeCalls.get(callId);
    return servers.open(sourceId, { tab: 'tools', item: toolName, values: args });
  }

  function decide(callId, decision) {
    const waiting = undecided.get(callId);
    if (waiting) {
      spoken.drop(waiting.call);
      waiting.resolve(decision);
      return;
    }
    const modelHasToKnow = spoken.decide(callId, decision);
    showAgain(callId);
    if (!modelHasToKnow) return;
    const place = approvals.get(callId)?.approvalBy === 'button' ? 'pressed' : 'say';
    isTellingDecision = true;
    onSay(translate(`tool.${place}.${decision === 'deny' ? 'deny' : 'allow'}`));
    isTellingDecision = false;
  }

  async function run({ callId, name, args, argsText }, answer) {
    if (argsText !== undefined) {
      answer(callId, { output: BAD_ARGUMENTS, isError: true });
      return;
    }
    answer(callId, await proxy.call(name, args, { callId }));
  }

  function handle(event, answer) {
    if (!isTellingDecision) spoken.hear(event);
    if (event.type === 'tool.call') run(event, answer);
    if (event.type === 'tool.cancel') event.callIds.forEach(proxy.cancel);
  }

  const ownTools = readPageTools(pageTools);
  if (ownTools.length) proxy.addTools(PAGE_TOOLS_ID, ownTools, { label: translate('tools.page') });
  if (hasSampleTools) proxy.addTools(SAMPLE_TOOLS_ID, createSampleTools(), { label: translate('tools.sample'), approval: 'hint', enabled: false });
  proxy.on('change', onChange);
  proxy.on('call', noteCall);

  return {
    servers,
    acceptsServers,
    sources: proxy.sources,
    entries: proxy.entries,
    offered,
    changeSource: proxy.setSource,
    setToolMode: proxy.setToolMode,
    handle,
    decide,
    openCall,
    showTrace: proxy.showTrace,
    forgetCalls: () => {
      madeCalls.clear();
      approvals.clear();
    },
    endSession: () => {
      spoken.clear();
      proxy.endSession();
    },
    getSetup: proxy.getSetup,
    applySetup: proxy.applySetup,
    destroy: proxy.destroy,
  };
}
