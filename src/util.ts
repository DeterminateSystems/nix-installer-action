export function truncateDerivation(drv: string): string {
  return drv.replace(/^\/nix\/store\/[a-z0-9]+-/, "").replace(/\.drv$/, "");
}

// `build-provenance-tags` is a Determinate Nix setting. Upstream Nix doesn't
// know it and warns about an unknown setting on every command, so only write
// it when installing Determinate Nix.
export function buildProvenanceTagsConf(
  determinate: boolean,
  tags: Record<string, string>,
): string {
  if (!determinate) {
    return "";
  }
  return `build-provenance-tags = ${JSON.stringify(tags)}\n`;
}
