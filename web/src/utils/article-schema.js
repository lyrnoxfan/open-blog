import { z } from "astro/zod";

// Shared build/publish contract. Unknown YAML keys stay in the original text.
/** @param {() => import("astro/zod").ZodType} image */
export function articleSchema(image = () => z.string(), author = "") {
  return z.object({
    author: z.string().default(author),
    pubDatetime: z.date(),
    modDatetime: z.date().optional().nullable(),
    title: z.string(),
    draft: z.boolean().optional(),
    pinned: z.boolean().default(false),
    tags: z.array(z.string()).default(["others"]),
    ogImage: image().or(z.string()).optional(),
    description: z.string(),
    canonicalURL: z.string().optional(),
    hideEditPost: z.boolean().optional(),
    timezone: z.string().optional(),
  });
}
