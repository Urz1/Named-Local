/**
 * Visible placeholders: `[Phone number]`. A placeholder starts with a letter, so JSON arrays
 * (`["a"]`, `[1,2]`) never match. Text with any placeholder left is not ready to copy or send.
 */
const PLACEHOLDER_SOURCE = "\\[[A-Za-z][A-Za-z0-9 /'’&.,:?-]{1,58}\\]";

export function findPlaceholders(text: string): string[] {
  const found = text.match(new RegExp(PLACEHOLDER_SOURCE, "g")) ?? [];
  return [...new Set(found)];
}

export function hasPlaceholders(text: string): boolean {
  return new RegExp(PLACEHOLDER_SOURCE).test(text);
}

/** A fact the owner has typed in, or the visible placeholder that stands in for it. */
export function factOr(value: string | null | undefined, label: string): string {
  const v = (value ?? "").trim();
  return v === "" ? `[${label}]` : v;
}
