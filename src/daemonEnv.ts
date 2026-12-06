const VALID_ENV_VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface LaunchDaemonCandidate {
  label: string;
  plistPath: string;
  sockets: string[];
}

/**
 * Resolve `daemon-env` input lines into concrete key/value environment entries.
 * Each non-blank, non-comment line is either `NAME` (forwarded from `sourceEnv` if set)
 * or `NAME=VALUE`.
 */
export function resolveDaemonEnv(
  lines: readonly string[] | null,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  onWarning?: (message: string) => void,
): Record<string, string> {
  if (!lines) {
    return {};
  }

  const resolved: Record<string, string> = {};

  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");
    const trimmed = line.trim();

    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }

    const eqIndex = line.indexOf("=");
    const name = eqIndex === -1 ? trimmed : line.slice(0, eqIndex).trim();
    if (!VALID_ENV_VAR_NAME.test(name)) {
      throw new Error(`Invalid environment variable name in daemon-env: "${name}"`);
    }

    let value: string | undefined;
    if (eqIndex === -1) {
      value = Object.hasOwn(sourceEnv, name) ? sourceEnv[name] : undefined;
    } else {
      value = line.slice(eqIndex + 1);
    }
    if (value === undefined) {
      onWarning?.(`Skipping daemon-env variable "${name}": not set in the step environment.`);
      continue;
    }

    assertValidEnvValue(name, value);
    // Define own property explicitly so names like `__proto__` do not invoke the prototype setter.
    Object.defineProperty(resolved, name, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return resolved;
}

function assertValidEnvValue(name: string, value: string): void {
  if (value.includes("\0") || value.includes("\n") || value.includes("\r")) {
    throw new Error(
      `Invalid value for daemon-env variable "${name}": NUL and newline characters are not allowed`,
    );
  }
}

/**
 * Escape a value for a double-quoted entry in a systemd `EnvironmentFile=` (`KEY="VALUE"`).
 * Per systemd.exec(5), backslash escapes `\`, `"`, `` ` ``, and `$`.
 */
export function escapeSystemdEnvFileValue(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("`", "\\`")
    .replaceAll("$", "\\$");
}

/** Render a systemd `EnvironmentFile=` with double-quoted `KEY="VALUE"` assignments. */
export function formatSystemdEnvFile(env: Record<string, string>): string {
  const lines = Object.entries(env).map(
    ([key, value]) => `${key}="${escapeSystemdEnvFileValue(value)}"`,
  );
  return `${lines.join("\n")}\n`;
}

/** Render a POSIX shell snippet exporting each entry with single-quoted literal values. */
export function formatPosixShellEnvFile(env: Record<string, string>): string {
  const lines = Object.entries(env).map(
    ([key, value]) => `export ${key}='${value.replaceAll("'", `'\\''`)}'`,
  );
  return `${lines.join("\n")}\n`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Merge `resolvedEnv` into JSON-serialized launchd plist `EnvironmentVariables`. */
export function mergePlistEnvironmentVariables(
  plistJson: string,
  resolvedEnv: Record<string, string>,
): string {
  const parsed: unknown = JSON.parse(plistJson);
  if (!isPlainRecord(parsed)) {
    throw new Error("Unexpected plist JSON structure: root must be a dictionary");
  }

  const existing = parsed.EnvironmentVariables;
  if (existing !== undefined && !isPlainRecord(existing)) {
    throw new Error("Unexpected plist JSON structure: EnvironmentVariables must be a dictionary");
  }

  const nextEnv: Record<string, unknown> = existing ? { ...existing } : {};
  for (const [key, value] of Object.entries(resolvedEnv)) {
    Object.defineProperty(nextEnv, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return JSON.stringify({ ...parsed, EnvironmentVariables: nextEnv });
}

/** Candidate macOS launchd definitions in preference order for Determinate vs upstream Nix. */
export function getDarwinLaunchDaemonCandidates(determinate: boolean): LaunchDaemonCandidate[] {
  const determinateDaemon: LaunchDaemonCandidate = {
    label: "systems.determinate.nix-daemon",
    plistPath: "/Library/LaunchDaemons/systems.determinate.nix-daemon.plist",
    sockets: ["/var/run/nix-daemon.socket", "/var/run/determinate-nixd.socket"],
  };
  const upstreamDaemon: LaunchDaemonCandidate = {
    label: "org.nixos.nix-daemon",
    plistPath: "/Library/LaunchDaemons/org.nixos.nix-daemon.plist",
    sockets: ["/var/run/nix-daemon.socket"],
  };

  return determinate ? [determinateDaemon, upstreamDaemon] : [upstreamDaemon, determinateDaemon];
}
