import type { CollectionEntry } from "astro:content";
import { slugifyStr } from "./slugify";
import postFilter from "./postFilter";
import { displayTag } from "./displayTag";

export interface TagInfo {
  tag: string;
  tagName: string;
  count: number;
  latest: Date;
  timezone?: string;
}

const getUniqueTags = (posts: CollectionEntry<"blog">[]): TagInfo[] => {
  const tagMap = new Map<string, TagInfo>();

  for (const { data } of posts.filter(postFilter)) {
    const seen = new Set<string>();
    for (const name of data.tags ?? []) {
      const tag = slugifyStr(name);
      // 同一篇文章里只统计一次指向相同类目页的标签。
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      const entry = tagMap.get(tag);
      if (!entry) {
        tagMap.set(tag, {
          tag,
          tagName: displayTag(name),
          count: 1,
          latest: data.pubDatetime,
          timezone: data.timezone,
        });
      } else {
        entry.count++;
        if (data.pubDatetime > entry.latest) {
          entry.latest = data.pubDatetime;
          entry.timezone = data.timezone;
        }
      }
    }
  }

  return [...tagMap.values()].sort(
    (a, b) => b.count - a.count || a.tagName.localeCompare(b.tagName, "zh-CN")
  );
};

export default getUniqueTags;
