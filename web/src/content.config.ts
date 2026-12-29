import { defineCollection } from "astro:content";
import { articleSchema } from "./utils/article-schema.js";
import { glob } from "astro/loaders";
import { SITE } from "@/config";
import guestHidden from "./data/guest-hidden.json";

export const BLOG_PATH = "src/data/blog";

// 访客分站构建（GUEST_BUILD=1）时，写作台标记「对访客隐藏」的文章直接不进集合，
// 列表、标签、归档、随机、OG 图、搜索索引都不会出现它们。总站构建不受影响。
const GUEST_EXCLUDES =
  process.env.GUEST_BUILD === "1"
    ? (guestHidden.hidden ?? []).map(slug => `!${slug}.md`)
    : [];

const blog = defineCollection({
  loader: glob({
    pattern: ["**/[^_]*.md", ...GUEST_EXCLUDES],
    base: `./${BLOG_PATH}`,
  }),
  schema: ({ image }) => articleSchema(image, SITE.author),
});

export const collections = { blog };
