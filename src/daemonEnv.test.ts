import { expect, test } from "vitest";

import {
  escapeSystemdEnvFileValue,
  formatPosixShellEnvFile,
  formatSystemdEnvFile,
  getDarwinLaunchDaemonCandidates,
  mergePlistEnvironmentVariables,
  resolveDaemonEnv,
} from "./daemonEnv.js";

test("resolveDaemonEnv returns empty object when input is null or empty", () => {
  expect(resolveDaemonEnv(null, {})).toStrictEqual({});
  expect(resolveDaemonEnv([], {})).toStrictEqual({});
  expect(resolveDaemonEnv(["", "   ", "# comment"], {})).toStrictEqual({});
});

test("resolveDaemonEnv forwards bare env vars from sourceEnv and warns when missing", () => {
  const warnings: string[] = [];
  const result = resolveDaemonEnv(
    ["GITHUB_TOKEN", "MISSING_VAR", "EMPTY_VAR"],
    { GITHUB_TOKEN: "ghs_secret_123", EMPTY_VAR: "" },
    (msg) => warnings.push(msg),
  );

  expect(result).toStrictEqual({
    GITHUB_TOKEN: "ghs_secret_123",
    EMPTY_VAR: "",
  });
  expect(warnings).toStrictEqual([
    'Skipping daemon-env variable "MISSING_VAR": not set in the step environment.',
  ]);
});

test("resolveDaemonEnv handles KEY=VALUE including equals signs and trailing spaces", () => {
  const result = resolveDaemonEnv(
    ["NODE_AUTH_TOKEN=tok=with=equals", "PLAIN=hello world ", "EMPTY=", "  TRIMMED_KEY  =value"],
    {},
  );

  expect(result).toStrictEqual({
    NODE_AUTH_TOKEN: "tok=with=equals",
    PLAIN: "hello world ",
    EMPTY: "",
    TRIMMED_KEY: "value",
  });
});

test("resolveDaemonEnv preserves __proto__ as an own property and ignores inherited prototype keys", () => {
  const warnings: string[] = [];
  const result = resolveDaemonEnv(["__proto__=token", "toString", "constructor"], {}, (msg) =>
    warnings.push(msg),
  );
  expect(Object.getOwnPropertyDescriptor(result, "__proto__")?.value).toBe("token");
  expect(warnings).toStrictEqual([
    'Skipping daemon-env variable "toString": not set in the step environment.',
    'Skipping daemon-env variable "constructor": not set in the step environment.',
  ]);
});

test("mergePlistEnvironmentVariables updates EnvironmentVariables without dropping existing plist keys", () => {
  const merged: unknown = JSON.parse(
    mergePlistEnvironmentVariables(
      JSON.stringify({
        Label: "systems.determinate.nix-daemon",
        RunAtLoad: false,
        EnvironmentVariables: { EXISTING: "keep" },
      }),
      { GITHUB_TOKEN: "ghs_secret", EXISTING: "updated" },
    ),
  );

  expect(merged).toStrictEqual({
    Label: "systems.determinate.nix-daemon",
    RunAtLoad: false,
    EnvironmentVariables: { EXISTING: "updated", GITHUB_TOKEN: "ghs_secret" },
  });
});

test("resolveDaemonEnv applies later overrides and strips CR line endings", () => {
  const result = resolveDaemonEnv(["FOO=first\r", "BAR=baz", "FOO"], { FOO: "from-env" });

  expect(result).toStrictEqual({
    FOO: "from-env",
    BAR: "baz",
  });
});

test("resolveDaemonEnv rejects invalid variable names and unsafe values", () => {
  expect(() => resolveDaemonEnv(["1BAD"], {})).toThrow(/Invalid environment variable name/);
  expect(() => resolveDaemonEnv(["BAD-NAME=1"], {})).toThrow(/Invalid environment variable name/);
  expect(() => resolveDaemonEnv(["FOO"], { FOO: "line1\nline2" })).toThrow(
    /NUL and newline characters/,
  );
  expect(() => resolveDaemonEnv(["FOO=bad\0val"], {})).toThrow(/NUL and newline characters/);
});

test("escapeSystemdEnvFileValue and formatSystemdEnvFile escape special chars", () => {
  expect(escapeSystemdEnvFileValue('a\\b"c`d$e%n')).toBe('a\\\\b\\"c\\`d\\$e%n');

  const envFile = formatSystemdEnvFile({
    GITHUB_TOKEN: "ghs_abc",
    TRICKY: 'v1\\2"3`4$5',
  });

  expect(envFile).toBe(['GITHUB_TOKEN="ghs_abc"', 'TRICKY="v1\\\\2\\"3\\`4\\$5"', ""].join("\n"));
});

test("formatPosixShellEnvFile safely single-quotes values and avoids subshell/glob expansion", () => {
  const shellFile = formatPosixShellEnvFile({
    l: "it's $(evil) `x` *",
    envFile: "/tmp/keep",
    PATH: "/opt/build-tools/bin",
  });

  expect(shellFile).toBe(
    [
      "export l='it'\\''s $(evil) `x` *'",
      "export envFile='/tmp/keep'",
      "export PATH='/opt/build-tools/bin'",
      "",
    ].join("\n"),
  );
});

test("getDarwinLaunchDaemonCandidates orders determinate vs upstream candidates", () => {
  expect(getDarwinLaunchDaemonCandidates(true).map((c) => c.label)).toStrictEqual([
    "systems.determinate.nix-daemon",
    "org.nixos.nix-daemon",
  ]);
  expect(getDarwinLaunchDaemonCandidates(false).map((c) => c.label)).toStrictEqual([
    "org.nixos.nix-daemon",
    "systems.determinate.nix-daemon",
  ]);
});
