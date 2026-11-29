// payroll-ops-mcp — scope gate, kill switch, path validation, and secrets-file
// hygiene. Pure Node (no npm imports): the unit tests in test/ exercise this
// module directly and must run without the MCP SDK installed (node --test).

// killSwitchActive reports the PAYROLL_OPS_MCP_DISABLED kill switch. Checked
// per call — flipping the env var takes effect on the next call.
export function killSwitchActive() {
  const v = process.env.PAYROLL_OPS_MCP_DISABLED;
  return v === "1" || v === "true" || v === "yes";
}

// loadApiKey reads the pk_ops_* key from its secrets file. The key must never
// be inline in MCP config JSON (the OpenClaw lesson) and the file must not be
// readable by group/other (mode 600). Returns "" when unavailable.
export async function loadApiKey(fs = defaultFs(), file = process.env.PAYROLL_OPS_KEY_FILE ?? "") {
  if (!file) return "";
  try {
    const stat = await fs.stat(file);
    if (stat.mode & 0o077) {
      console.error(
        `payroll-ops-mcp: secrets file ${file} must be mode 600 (found ${stat.mode.toString(8)}). ` +
          "Fix with: chmod 600 <file>",
      );
      return "";
    }
    const key = (await fs.readFile(file, "utf8")).trim();
    if (!key.startsWith("pk_ops_")) {
      console.error(`payroll-ops-mcp: ${file} does not contain a pk_ops_* key`);
      return "";
    }
    return key;
  } catch (err) {
    console.error(`payroll-ops-mcp: cannot read secrets file ${file}: ${err.message}`);
    return "";
  }
}

function defaultFs() {
  return {
    stat: (p) => import("node:fs/promises").then((m) => m.stat(p)),
    readFile: (p, enc) => import("node:fs/promises").then((m) => m.readFile(p, enc)),
  };
}

// ensureWriteScope refuses non-GET verbs before forwarding when the key's
// effective scope is not read_write. The backend re-checks independently.
// The fetcher (key introspection) is injectable for tests and supplied by the
// server at the call site; if it is missing or fails, the mutation is refused
// — never silently widened.
export async function ensureWriteScope(method, fetcher) {
  if (method === "GET" || method === "HEAD") return { ok: true };
  let info;
  try {
    info = await fetcher();
  } catch (err) {
    // If introspection itself fails, do not silently widen: refuse the
    // mutation with the underlying failure.
    return { ok: false, reason: `cannot verify key scope: ${err.message}` };
  }
  if (info.effective_scope !== "read_write") {
    return {
      ok: false,
      reason:
        `key "${info.agent_name}" effective scope is ${info.effective_scope} — mutations need ` +
        "scope=read_write (an admin toggles it in Settings → API Keys; read_write auto-reverts after the write window)",
    };
  }
  return { ok: true };
}

// validatePath confines forwarded paths to the /api/v1 admin surface: no full
// URLs (SSRF), no other hosts, no protocol-relative tricks.
export function validatePath(path) {
  if (typeof path !== "string") return { ok: false, reason: "path must be a string" };
  if (!path.startsWith("/api/v1")) {
    return { ok: false, reason: "path must be absolute under /api/v1 (e.g. /api/v1/employees)" };
  }
  if (path.includes("://") || path.startsWith("//")) {
    return { ok: false, reason: "path must not be a URL" };
  }
  if (/\s/.test(path)) return { ok: false, reason: "path must not contain whitespace" };
  return { ok: true };
}

// buildURL joins BASE_URL with an /api/v1-anchored path, tolerating a BASE_URL
// that already carries the /api/v1 suffix (the chat server's convention) or
// one that does not — never doubling the prefix.
export function buildURL(baseUrl, path, query) {
  const suffix = path.startsWith("/api/v1") && baseUrl.endsWith("/api/v1") ? path.slice("/api/v1".length) : path;
  return `${baseUrl}${suffix}${query ? `?${query}` : ""}`;
}
