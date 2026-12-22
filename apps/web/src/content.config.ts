import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const guides = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/guides" }),
  schema: z.object({
    title: z.string().min(10).max(90),
    description: z.string().min(50).max(170),
    /** Short line shown under the title and in lists. */
    standfirst: z.string().min(10).max(200),
    published: z.coerce.date(),
    updated: z.coerce.date(),
    order: z.number().int(),
    /** Source ids from src/data/sources.ts, in the order their numbers appear in the text. */
    sources: z.array(z.string()).default([]),
    /** Slugs of related guides. */
    related: z.array(z.string()).default([]),
  }),
});

export const collections = { guides };
