const TOOL_SETUP = 'saved-tools';

const isSame = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function mergeEntries({ before, after, stored }) {
  const isChangedHere = (name) => !isSame(before[name], after[name]);
  const names = new Set([...Object.keys(stored), ...Object.keys(after)]);
  const merged = [...names].map((name) => [name, isChangedHere(name) ? after[name] : stored[name]]);
  return Object.fromEntries(merged.filter(([, value]) => value !== undefined));
}

function serversByAddress(toolSetup) {
  const servers = Array.isArray(toolSetup?.servers) ? toolSetup.servers : [];
  return Object.fromEntries(servers.filter((server) => server?.url).map((server) => [server.url, server]));
}

function mergeToolSetups({ before, after, stored }) {
  const mergePart = (partOf) => mergeEntries({ before: partOf(before), after: partOf(after), stored: partOf(stored) });
  const isTimeoutChangedHere = !isSame(before?.callTimeoutMs ?? null, after.callTimeoutMs);
  return {
    servers: Object.values(mergePart(serversByAddress)),
    local: mergePart((toolSetup) => toolSetup?.local ?? {}),
    callTimeoutMs: isTimeoutChangedHere ? after.callTimeoutMs : (stored.callTimeoutMs ?? null),
  };
}

export function createSavedToolSetup({ values }) {
  let setupOfThisTab = null;
  const read = () => values.readJson(TOOL_SETUP);

  function save(toolSetup) {
    const stored = read();
    const merged = stored ? mergeToolSetups({ before: setupOfThisTab, after: toolSetup, stored }) : toolSetup;
    setupOfThisTab = toolSetup;
    values.write(TOOL_SETUP, merged);
  }

  return {
    read,
    startFrom: (toolSetup) => {
      setupOfThisTab = toolSetup;
    },
    save,
  };
}
