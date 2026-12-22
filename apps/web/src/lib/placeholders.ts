/** A value is a placeholder if it is empty or still wrapped in [brackets] anywhere. */
export function isPlaceholder(value: string): boolean {
  const v = value.trim();
  return v === "" || /\[[^\]]*\]/.test(v) || /example\.(com|org|net)/i.test(v);
}

export interface SiteConfig {
  siteUrl: string;
  owner: { name: string; address: string; email: string };
  legalReviewed: boolean;
}

/** Returns the dotted names of every config value that is still a placeholder. */
export function findPlaceholders(cfg: SiteConfig): string[] {
  const entries: [string, string][] = [
    ["siteUrl", cfg.siteUrl],
    ["owner.name", cfg.owner.name],
    ["owner.address", cfg.owner.address],
    ["owner.email", cfg.owner.email],
  ];
  return entries.filter(([, v]) => isPlaceholder(v)).map(([k]) => k);
}
