// Drives the real entrypoint over stdio, the way an MCP client would.
// The environment is scrubbed of every BLIZZARD_* variable first, then
// the caller's overlay is applied, so developer credentials stored in
// the shell can never leak into a test run.

const ENTRY = "src/main.ts";
const ROOT = `${import.meta.dir}/..`;

/** Environment for a spawned server: no inherited BLIZZARD_*, plus overlay. */
export function scrubbedEnv(
  overlay: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  const base: Record<string, string> = {};
  for (const [key, value] of Object.entries(Bun.env)) {
    if (!key.startsWith("BLIZZARD_") && value !== undefined) base[key] = value;
  }
  return { ...base, ...overlay };
}

export interface Session {
  /** Sends one JSON-RPC request and resolves with the reply frame. */
  request: (method: string, params?: unknown) => Promise<Record<string, unknown>>;
  /** Completes the handshake so the server accepts other requests. */
  initialize: () => Promise<Record<string, unknown>>;
  /** stderr captured so far. */
  stderr: () => string;
  /** Every frame the server wrote to stdout. */
  stdout: () => string;
  stop: () => void;
}

export function openSession(
  argv: string[] = [],
  env: Record<string, string | undefined> = {},
): Session {
  const proc = Bun.spawn(["bun", ENTRY, ...argv], {
    cwd: ROOT,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: scrubbedEnv(env),
  });

  const pending = new Map<number, (frame: Record<string, unknown>) => void>();
  let nextId = 1;
  let out = "";
  let err = "";

  let buffered = "";
  const dispatch = (line: string) => {
    if (line.trim().length === 0) return;
    const frame = JSON.parse(line) as { id?: number };
    if (frame.id === undefined) return;
    const resolve = pending.get(frame.id);
    if (resolve) {
      pending.delete(frame.id);
      resolve(frame as Record<string, unknown>);
    }
  };
  void (async () => {
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const text = decoder.decode(value, { stream: true });
      out += text;
      buffered += text;
      let index = buffered.indexOf("\n");
      while (index >= 0) {
        dispatch(buffered.slice(0, index));
        buffered = buffered.slice(index + 1);
        index = buffered.indexOf("\n");
      }
    }
  })();
  void (async () => {
    const reader = proc.stderr.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      err += decoder.decode(value, { stream: true });
    }
  })();

  const request = (method: string, params: unknown = {}) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      proc.stdin.flush();
    });

  const initialize = async () => {
    const reply = await request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    proc.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
    );
    proc.stdin.flush();
    return reply;
  };

  return {
    request,
    initialize,
    stdout: () => out,
    stderr: () => err,
    stop: () => {
      proc.kill();
    },
  };
}
