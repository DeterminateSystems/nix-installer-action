import { stripVTControlCharacters } from "node:util";

import { getExecOutput } from "@actions/exec";

import type { DEvent } from "./events.js";

// CI summaries have a max length of "1024k" which I assume to be 1048576 bytes.
// Generously, the mermaid doc is about 50,000 bytes.
// Rounding it all down a bit further for wiggle room, that leaves lots of log space.
const defaultMaxSummaryLength = 995_000;

// Returns the first failure event for each derivation.
// A derivation that is retried fails more than once, and its log is the same each time.
export function getBuildFailures(events: DEvent[]): DEvent[] {
  const seen = new Set<string>();
  return events.filter((event: DEvent): boolean => {
    if (event.c !== "BuildFailureResponseEventV1" || seen.has(event.drv)) {
      return false;
    }
    seen.add(event.drv);
    return true;
  });
}

export interface FailureSummary {
  // Each chunk is a multi-line string that the caller writes in one call.
  logChunks: string[];
  markdownLines: string[];
}

export async function summarizeFailures(
  events: DEvent[],
  getLog: (drv: string) => Promise<string | undefined> = getLogFromNix,
  maxLength: number = defaultMaxSummaryLength,
): Promise<FailureSummary | undefined> {
  const failures = getBuildFailures(events);

  if (failures.length === 0) {
    return undefined;
  }

  const logChunks = [];
  const markdownLines = [];

  logChunks.push(
    [
      `\u001b[38;2;255;0;0mBuild logs from ${failures.length} failure${failures.length === 1 ? "" : "s"}`,
      `The following build logs are also available in the Markdown summary:`,
    ].join("\n"),
  );
  markdownLines.push(`### Build error review :boom:`);
  markdownLines.push("> [!NOTE]");
  markdownLines.push(`> ${failures.length} build${failures.length === 1 ? "" : "s"} failed`);

  const markdownLogChunks: {
    drv: string;
    txtLines: string[];
    mdLines: string[];
  }[] = [];
  for (const event of failures) {
    const markdownLogChunk = [];
    const txtLogChunk = [];
    txtLogChunk.push(`::group::Failed build: ${event.drv}`);

    const log = (await getLog(event.drv)) ?? "(failure reading the log for this derivation.)";
    const indented = log.split("\n").map((line) => `    ${line}`);

    markdownLogChunk.push(
      `<details><summary>Failure log: <code>${event.drv.replace(/^(\/nix[^-]*-)(.*)(\.drv)$/, "$1<strong>$2</strong>$3")}</code></summary>`,
    );
    markdownLogChunk.push("");

    for (const line of indented) {
      txtLogChunk.push(line);
      markdownLogChunk.push(stripVTControlCharacters(line));
    }
    markdownLogChunk.push("");
    markdownLogChunk.push("</details>");
    markdownLogChunk.push("");

    markdownLogChunks.push({
      drv: event.drv,
      mdLines: markdownLogChunk,
      txtLines: txtLogChunk,
    });
    txtLogChunk.push(`::endgroup::`);
  }

  const skippedChunks = [];

  // Add markdown log chunks until we exceed the max length
  let markdownLength = markdownLines.join("\n").length;
  for (const chunk of markdownLogChunks) {
    const chunkLength = chunk.mdLines.join("\n").length;
    if (markdownLength + chunkLength > maxLength) {
      skippedChunks.push(chunk);
    } else {
      logChunks.push(chunk.txtLines.join("\n"));
      markdownLines.push(...chunk.mdLines);
      markdownLength += chunkLength;
    }
  }

  if (skippedChunks.length > 0) {
    markdownLines.push(
      "",
      "> [!NOTE]",
      `> The following ${skippedChunks.length === 1 ? "failure has" : "failures have"} been omitted due to GitHub Actions' summary length limitations.`,
      "> The full logs are available in the post-run phase of the Nix Installer Action.",
    );

    logChunks.push("The following build logs are NOT available in the Markdown summary:");
    for (const chunk of skippedChunks) {
      markdownLines.push(`> * \`${chunk.drv}\``);
      logChunks.push(chunk.txtLines.join("\n"));
    }
  }

  return { logChunks, markdownLines };
}

export async function getLogFromNix(
  drv: string,
  env?: Record<string, string>,
): Promise<string | undefined> {
  const output = await getExecOutput("nix", ["log", drv], {
    silent: true,
    env,
  });

  return output.stdout;
}
