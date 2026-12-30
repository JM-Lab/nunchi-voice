function withNames(shown, { name, inputSchema }) {
  const required = inputSchema?.required;
  return { ...shown, name, ...(required ? { inputSchema: { ...shown.inputSchema, required } } : {}) };
}

export function createConnection({ Conn, url, name, headers = {}, clientInfo, onChange }) {
  const connection = new Conn({ url, name, headers }, { ...(clientInfo ? { clientInfo } : {}), onListsChanged: readListsAgain });
  const withoutSecrets = (value) => connection.trace.scrub(value);

  async function readListsAgain() {
    await connection.lists().catch(() => {});
    onChange();
  }

  function seen() {
    return {
      name,
      state: connection.state,
      needAuth: connection.needAuth,
      error: withoutSecrets(connection.error),
      asking: 0,
      tools: connection.tools.map((tool) => withNames(withoutSecrets(tool), tool)),
    };
  }

  async function request(method, params, { signal, timeout } = {}) {
    try {
      return withoutSecrets(await connection.send(method, params, { signal, timeout }));
    } catch (error) {
      throw Object.assign(new Error(withoutSecrets(String(error?.message ?? error))), { code: error?.code });
    }
  }

  async function connect() {
    const connecting = connection.connect().catch(() => {});
    onChange();
    await connecting;
    onChange();
  }

  return { seen, request, connect, close: () => connection.disconnect() };
}
