/** 与邮票共用月份边界，12 月至次年 2 月属于冬季。 */
export const seasons = [
  { id: "spring", name: "春藤" },
  { id: "summer", name: "夏柳" },
  { id: "autumn", name: "秋枫" },
  { id: "winter", name: "冬雪" },
] as const;

export type Season = (typeof seasons)[number]["id"];

// 月份与 dayjs.month() 一致，从 0 开始。
export const seasonOf = (month: number) =>
  seasons[Math.floor(((month + 10) % 12) / 3)].id;
