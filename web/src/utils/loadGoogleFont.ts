// 同一份 text/weight 在一次构建里会被重复请求（og.png 与动态文章图），缓存 promise 避免重复下载。
const fontCache = new Map<string, Promise<ArrayBuffer>>();

async function downloadGoogleFont(
  font: string,
  text: string,
  weight: number
): Promise<ArrayBuffer> {
  const API = `https://fonts.googleapis.com/css2?family=${font}:wght@${weight}&text=${encodeURIComponent(text)}`;

  const css = await (
    await fetch(API, {
      signal: AbortSignal.timeout(15_000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10_6_8; de-at) AppleWebKit/533.21.1 (KHTML, like Gecko) Version/5.0.5 Safari/533.21.1",
      },
    })
  ).text();

  const resource = css.match(
    /src: url\((.+?)\) format\('(opentype|truetype)'\)/
  );

  if (!resource) throw new Error("Failed to download dynamic font");

  const res = await fetch(resource[1], { signal: AbortSignal.timeout(15_000) });

  if (!res.ok) {
    throw new Error("Failed to download dynamic font. Status: " + res.status);
  }

  return res.arrayBuffer();
}

function loadGoogleFont(
  font: string,
  text: string,
  weight: number
): Promise<ArrayBuffer> {
  const key = `${font}:${weight}:${text}`;
  const pending = fontCache.get(key);
  if (pending) return pending;
  const request = downloadGoogleFont(font, text, weight);
  fontCache.set(key, request);
  request.catch(() => fontCache.delete(key));
  return request;
}

async function loadGoogleFonts(
  text: string
): Promise<
  Array<{ name: string; data: ArrayBuffer; weight: number; style: string }>
> {
  // 衬线中文字体：Google Fonts 的 text= 参数只下发用到的字形，体积很小
  const fontsConfig = [
    {
      name: "Noto Serif SC",
      font: "Noto+Serif+SC",
      weight: 400,
      style: "normal",
    },
    {
      name: "Noto Serif SC",
      font: "Noto+Serif+SC",
      weight: 700,
      style: "normal",
    },
  ];

  const fonts = await Promise.all(
    fontsConfig.map(async ({ name, font, weight, style }) => {
      const data = await loadGoogleFont(font, text, weight);
      return { name, data, weight, style };
    })
  );

  return fonts;
}

export default loadGoogleFonts;
