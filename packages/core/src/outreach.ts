import { factOr, findPlaceholders } from "./placeholders";

/** Merge fields available in outreach scripts. Source: docs/business/files/05-delivery-and-scripts.md. */
export const MERGE_FIELDS = {
  business: "Business name",
  city: "City",
  service: "Type of business (e.g. plumber, roofer, pool company)",
  first_name: "First name",
  rating: "Google rating",
  owner_name: "Your name",
  owner_phone: "Your phone",
  owner_website: "Your website",
  link: "Link or attachment",
} as const;
export type MergeField = keyof typeof MERGE_FIELDS;
export type MergeContext = Partial<Record<MergeField, string | null | undefined>>;

export interface ScriptTemplate {
  key: string;
  title: string;
  channel: "email" | "phone";
  subject?: string;
  body: string;
}

export const SCRIPTS: readonly ScriptTemplate[] = [
  {
    key: "A",
    title: "Script A: first contact email",
    channel: "email",
    subject: "ChatGPT named 3 businesses in {{city}}. Yours wasn't one.",
    body: `Hi {{first_name}},

I asked ChatGPT, Google's AI and Gemini: "Who is the best {{service}} in {{city}}?"

It named three companies. {{business}} did not come up, even though you are on Google Maps at {{rating}} stars.

I attached a screenshot of the answer. AI answers vary by day and by tool, so this is one answer, not a verdict.

I do a free 10-minute check for {{business}} and send you the screenshots, so you can see it yourself. No cost, no sign-up.

Want me to send it?

{{owner_name}}
WhenAIAsks
{{owner_phone}} · {{owner_website}}`,
  },
  {
    key: "B",
    title: "Script B: follow-up (2 days later)",
    channel: "email",
    subject: "Re: ChatGPT named 3 businesses in {{city}}",
    body: `Hi {{first_name}},

Just floating this back up. Here is the screenshot again: {{link}}.

If it is not a priority right now, no problem. If you want, I can still send the free check, it takes me 10 minutes and costs you nothing.

{{owner_name}}`,
  },
  {
    key: "C",
    title: "Script C: phone call",
    channel: "phone",
    body: `You: "Hi {{first_name}}, it's {{owner_name}} from WhenAIAsks. I sent you a note because I asked ChatGPT who the best {{service}} in {{city}} is, and it did not name {{business}}. Did that note reach you?"
→ If no: "No problem, it's a short one. Can I ask, do you get much work from Google Maps or mostly word of mouth?"
→ Listen. Then: "Right. So here is what I do: I check whether AI tools name you, fix the things they read, your Google profile, your listings, the words on your site, and then check again in two weeks to see what changed. It's $349 once. The first check is free. If the free check shows nothing to fix, I'll tell you."
→ Close: "Shall I send the free check today?"

Objections:
- "Too expensive." → "It's less than one job. If one job comes from it, it's paid for. If now is not the time, the free check stays open."
- "I don't believe AI matters." → "Fair. That's why the free check exists, I'll send you the screenshot of who it names instead of you. Then you decide."
- "I don't have time." → "You don't need time. I need access to your Google profile and about 10 minutes of your approval. That's it."
- "Can you guarantee I'll be named?" → "No, and nobody honest can. I fix the things AI reads and show you a before and after check. That's the deal."`,
  },
];

/** Replaces `{{field}}` with the value, or with a visible `[Label]` placeholder when it is empty. */
export function mergeScript(template: string, ctx: MergeContext): string {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => {
    if (!Object.hasOwn(MERGE_FIELDS, key)) return whole;
    const k = key as MergeField;
    return factOr(ctx[k], MERGE_FIELDS[k]);
  });
}

export function missingMergeFields(text: string): string[] {
  return findPlaceholders(text);
}

/** "Maria Lopez" -> "Maria". Falls back to nothing (a placeholder is shown instead). */
export function firstName(contact: string | null | undefined): string {
  return (contact ?? "").trim().split(/\s+/)[0] ?? "";
}
