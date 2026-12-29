import type { Season } from "@/utils/seasons";

const inks: Record<Season, string> = {
  spring: "#644c95",
  summer: "#276251",
  autumn: "#984829",
  winter: "#365587",
};

type Card = {
  text: string;
  title: string;
  date: string;
  author: string;
  seal: string;
  season: Season;
  image: HTMLImageElement;
};

// 根据实际字宽排版。优先保留完整的西文单词，避免拆开 emoji 和组合字符。
const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh", { granularity: "grapheme" })
    : null;
export const glyphs = (text: string) =>
  segmenter
    ? Array.from(segmenter.segment(text), c => c.segment)
    : Array.from(text);

function wrap(ctx: CanvasRenderingContext2D, text: string) {
  const lines: string[] = [];
  const fits = (line: string) => ctx.measureText(line).width <= 874;
  const words = text
    .split(/([a-zA-Z0-9'’_-]+)/)
    .flatMap(part =>
      /^[a-zA-Z0-9'’_-]+$/.test(part) && fits(part) ? [part] : glyphs(part)
    );
  let line = "";
  for (const word of words) {
    if (line && !fits(line + word)) {
      // 中文行首禁则。将上一行末尾的字带到新行，与标点一起排。
      const tail =
        /[（「《“『]$/u.test(line) ||
        /^[，、。？！：；」）》”』…,.!?]/u.test(word)
          ? glyphs(line).pop()!
          : "";
      lines.push(line.slice(0, line.length - tail.length).trimEnd());
      line = tail;
    }
    if (line || word.trim()) line += word;
  }
  if (line) lines.push(line);
  return lines;
}

export function paintCard(canvas: HTMLCanvasElement, card: Card) {
  const ctx = canvas.getContext("2d")!;
  const styles = getComputedStyle(canvas);
  const serif = styles.getPropertyValue("--ff-serif");
  const accent = inks[card.season];
  ctx.save();
  ctx.fillStyle = "#fffcf7";
  ctx.fillRect(0, 0, 1080, 1350);

  // 从横幅右侧取一幅竖笺的山水，保留原图比例，向纸面晕开。
  const height = 589;
  const width = (height * card.image.naturalWidth) / card.image.naturalHeight;
  ctx.drawImage(card.image, 1080 - width, 1350 - height, width, height);
  const mist = ctx.createLinearGradient(0, 1350 - height, 0, 1350);
  mist.addColorStop(0, "#fffcf7");
  mist.addColorStop(0.35, "#fffcf722");
  mist.addColorStop(0.78, "#fffcf700");
  mist.addColorStop(1, "#fffcf790");
  ctx.fillStyle = mist;
  ctx.fillRect(0, 1350 - height, 1080, height);
  ctx.strokeStyle = accent + "55";
  ctx.lineWidth = 2;
  ctx.strokeRect(35, 35, 1010, 1280);
  ctx.fillStyle = accent;
  ctx.font = "600 42px " + serif;
  ctx.fillText("藤 笺", 98, 146);
  ctx.save();
  ctx.translate(241, 128);
  ctx.rotate(-0.08);
  ctx.fillStyle = "#b53846";
  ctx.beginPath();
  ctx.roundRect(-24, -24, 48, 48, 6);
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.font = "600 34px " + serif;
  ctx.fillText(card.seal, -17, 13, 34);
  ctx.restore();
  ctx.font = "italic 35px Georgia,serif";
  ctx.textAlign = "right";
  ctx.fillText(card.date, 982, 145);
  ctx.textAlign = "left";
  ctx.fillStyle = accent + "55";
  ctx.fillRect(99, 194, 882, 2);

  let size = 68;
  let lines: string[];
  do {
    ctx.font = "500 " + size + "px " + serif;
    lines = wrap(ctx, card.text);
    if (lines.length * size * 1.62 <= 485) break;
    size -= 2;
  } while (size >= 38);
  const step = size * 1.62;
  const start = 484 - ((lines.length - 1) * step) / 2;
  ctx.fillStyle = "#292539";
  lines.forEach((line, i) => ctx.fillText(line, 101, start + i * step, 878));
  ctx.fillStyle = accent;
  ctx.font = "500 34px " + serif;
  let source = "《" + card.title + "》";
  if (ctx.measureText(source).width > 645) {
    const chars = glyphs(card.title).slice(0, 60);
    while (
      chars.length &&
      ctx.measureText("《" + chars.join("") + "…》").width > 645
    )
      chars.pop();
    source = "《" + chars.join("") + "…》";
  }
  ctx.fillText(source, 90, 776);
  ctx.textAlign = "right";
  ctx.font = "55px " + styles.getPropertyValue("--ff-sig");
  ctx.fillText(card.author, 977, 776, 210);
  ctx.restore();
}
