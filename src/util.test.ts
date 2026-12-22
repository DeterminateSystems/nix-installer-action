import { expect, test } from "vitest";

import { buildProvenanceTagsConf } from "./util.js";

const tags = { github_sha: "abc123", builder: "github-actions" };

test("build-provenance-tags is written for Determinate Nix", () => {
  expect(buildProvenanceTagsConf(true, tags)).toBe(
    'build-provenance-tags = {"github_sha":"abc123","builder":"github-actions"}\n',
  );
});

test("build-provenance-tags is not written for upstream Nix", () => {
  expect(buildProvenanceTagsConf(false, tags)).toBe("");
});
