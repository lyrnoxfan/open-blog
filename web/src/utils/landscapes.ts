import { getImage } from "astro:assets";
import type { Season } from "./seasons";
import day from "@/assets/wisteria.webp";
import night from "@/assets/moonlit.webp";
import compact from "@/assets/moonlit-mobile.webp";

import summerDay from "@/assets/summer-day.webp";
import summerNight from "@/assets/summer-night.webp";
import autumnDay from "@/assets/autumn-day.webp";
import autumnNight from "@/assets/autumn-night.webp";
import winterDay from "@/assets/winter-day.webp";
import winterNight from "@/assets/winter-night.webp";

export const landscapes = {
  spring: { light: day, dark: night, compact: compact },
  summer: { light: summerDay, dark: summerNight },
  autumn: { light: autumnDay, dark: autumnNight },
  winter: { light: winterDay, dark: winterNight },
};

// 卷首的缩略图、类目书封和文末推荐共用两档尺寸。浏览器只下载当前主题。
export async function sceneThumbnail(season: Season, width: 360 | 640 = 640) {
  const imageUrl = async (src: ImageMetadata) => {
    const image = await getImage({
      src,
      width,
      layout: "none",
      quality: width === 360 ? 78 : 76,
      format: "webp",
    });
    return `url("${image.src}")`;
  };
  const { light, dark } = landscapes[season];
  const [day, night] = await Promise.all([imageUrl(light), imageUrl(dark)]);
  return { day, night };
}
