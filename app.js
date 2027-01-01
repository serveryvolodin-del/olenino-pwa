"use strict";

const views = [...document.querySelectorAll("main > .view")];
const navigationLinks = document.querySelectorAll(".bottom-nav a");

function showView() {
  const view = views.find((section) => `#${section.id}` === location.hash) ?? views[0];
  for (const section of views) section.hidden = section !== view;
  for (const link of navigationLinks) {
    if (link.hash === `#${view.id}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  return view;
}

showView();
window.addEventListener("hashchange", () => {
  const view = showView();
  view.querySelector("h1").focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

const posterFields = document.querySelector("#poster-fields");
const temple = document.querySelector("#temple");
const titleField = document.querySelector("#poster-title");
const scheduleField = document.querySelector("#schedule");
const poster = document.querySelector("#poster");
const downloadLink = document.querySelector("#download");
const exportStatus = document.querySelector("#export-status");
const exportHelp = document.querySelector("#export-help");
const exportImage = document.querySelector("#export-image");
const previewError = document.querySelector("#preview-error");
const context = poster.getContext("2d");

const designSize = 1080;
const textWidth = 872;
const columnGap = 48;
const artworkByTemple = {
  olenino: { path: "assets/olenino-cover.png?v=5", image: new Image() },
  "molodoy-tud": { path: "assets/molodoy-tud.png", image: new Image() }
};
const serif = 'Georgia, "Times New Roman", serif';
const graphemes = new Intl.Segmenter("ru", { granularity: "grapheme" });
const month = String.raw`января|янв\.?|февраля|фев\.?|марта|мар\.?|апреля|апр\.?|мая|июня|июн\.?|июля|июл\.?|августа|авг\.?|сентября|сент\.?|октября|окт\.?|ноября|нояб?\.?|декабря|дек\.?`;
const day = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const calendarDate = String.raw`${day}(?:[./-](?:0?[1-9]|1[0-2])(?:[./-](?:\d{4}|\d{2}))?|\s+(?:${month})(?:\s+\d{4})?)`;
const clockTime = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d`;
const dateOrTime = new RegExp(
  String.raw`(?<![\p{L}\d])(${calendarDate}|${clockTime}(?:\s*[-–—]\s*${clockTime})?)(?![\p{L}\d])`,
  "giu"
);
let canDownload = false;

function splitWords(text, highlightDates) {
  const fragments = highlightDates ? text.split(dateOrTime) : [text];
  const words = [];
  let word = [];

  fragments.forEach((fragment, index) => {
    if (index % 2 === 1) {
      // Берём дату или диапазон времени целиком, чтобы перенос не разделял их.
      word.push({ text: fragment, accent: true });
      return;
    }
    for (const token of fragment.match(/\s+|\S+/gu) || []) {
      if (/^\s/u.test(token)) {
        if (word.length) words.push(word);
        word = [];
      } else {
        word.push({ text: token, accent: false });
      }
    }
  });

  if (word.length) words.push(word);
  return words;
}

function wrapWords(words, fonts, maxWidth) {
  const spaceWidth = measure({ text: " ", accent: false }).width;
  const lines = [];
  let line = [];
  let width = 0;

  function measure(run) {
    context.font = run.accent ? fonts.bold : fonts.normal;
    return { ...run, width: context.measureText(run.text).width };
  }

  function breakLine() {
    lines.push({ runs: line, width });
    line = [];
    width = 0;
  }

  for (const word of words) {
    const runs = word.map(measure);
    const wordWidth = runs.reduce((total, run) => total + run.width, 0);
    if (line.length && width + spaceWidth + wordWidth > maxWidth) breakLine();

    if (wordWidth > maxWidth) {
      for (const run of runs) {
        for (const { segment } of graphemes.segment(run.text)) {
          const character = measure({ text: segment, accent: run.accent });
          if (width + character.width > maxWidth && line.length) breakLine();
          line.push(character);
          width += character.width;
        }
      }
      continue;
    }

    if (line.length) {
      line.push({ text: " ", width: spaceWidth, accent: false });
      width += spaceWidth;
    }
    line.push(...runs);
    width += wordWidth;
  }
  breakLine();
  return lines;
}

function makeScheduleColumn(entries, fonts, maxWidth, spacing) {
  let height = 0;
  let width = 0;
  const rows = entries.map((words) => {
    const lines = words.length ? wrapWords(words, fonts, maxWidth) : [];
    const rowHeight = lines.length ? lines.length * spacing + spacing * 0.17 : spacing * 0.52;
    width = Math.max(width, ...lines.map((line) => line.width));
    height += rowHeight;
    return { lines, height: rowHeight };
  });
  return { rows, height, width };
}

function splitColumns(rows, totalHeight) {
  let split = 1;
  let firstHeight = rows[0].height;
  while (split < rows.length - 1) {
    const nextHeight = firstHeight + rows[split].height;
    if (nextHeight + firstHeight >= totalHeight) break;
    firstHeight = nextHeight;
    split++;
  }
  return {
    height: Math.max(firstHeight, totalHeight - firstHeight),
    left: rows.slice(0, split),
    right: rows.slice(split)
  };
}

function fitLayout(title, schedule, contentHeight, gap) {
  const titleWords = splitWords(title, false);
  const titleFonts = {};
  let titleLines;
  let titleSpacing;

  for (let size = 62; size >= 38; size -= 4) {
    titleFonts.normal = `bold ${size}px ${serif}`;
    titleLines = wrapWords(titleWords, titleFonts, textWidth);
    titleSpacing = size * 1.16;
    if (titleLines.length <= 2) break;
  }

  const titleHeight = titleLines.length * titleSpacing;
  const maxScheduleHeight = contentHeight - titleHeight - gap;
  const entries = schedule.replace(/\n(?:[^\S\n]*\n)+/gu, "\n\n")
    .split("\n")
    .map((paragraph) => splitWords(paragraph, true));

  for (let size = 42; size >= 18; size -= 2) {
    const fonts = { normal: `${size}px ${serif}`, bold: `bold ${size}px ${serif}` };
    const spacing = size * 1.25;
    const column = makeScheduleColumn(entries, fonts, textWidth, spacing);
    const layout = { titleLines, titleFonts, titleSpacing, titleHeight, gap, fonts, spacing };

    if (column.height <= maxScheduleHeight) {
      return { ...layout, scheduleHeight: column.height,
        columns: [{ rows: column.rows, x: (designSize - column.width) / 2 }] };
    }

    if (size <= 34 && entries.length > 1) {
      const columnWidth = (textWidth - columnGap) / 2;
      const narrow = makeScheduleColumn(entries, fonts, columnWidth, spacing);
      const columns = splitColumns(narrow.rows, narrow.height);
      if (columns.height <= maxScheduleHeight) {
        const left = (designSize - textWidth) / 2;
        return { ...layout, scheduleHeight: columns.height, columns: [
          { rows: columns.left, x: left },
          { rows: columns.right, x: left + columnWidth + columnGap }
        ] };
      }
    }
  }
  return null;
}

function drawLine(line, fonts, x, y) {
  for (const run of line.runs) {
    context.font = run.accent ? fonts.bold : fonts.normal;
    context.fillStyle = run.accent ? "#78552e" : "#34291e";
    context.fillText(run.text, x, y);
    x += run.width;
  }
}

function renderPoster() {
  const title = titleField.value.trim();
  const schedule = scheduleField.value.trim();
  const templeName = temple.selectedOptions[0].textContent;
  const artwork = artworkByTemple[temple.value];
  const image = artwork.image;
  const artworkReady = image.complete && image.naturalWidth > 0;
  const coverHeight = artworkReady ? designSize * image.naturalHeight / image.naturalWidth : 0;
  const contentTop = coverHeight + 34;
  const contentHeight = 1000 - contentTop;
  const scale = poster.width / designSize;

  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.fillStyle = "#f7efdf";
  context.fillRect(0, 0, designSize, designSize);
  context.strokeStyle = "#bfa57b";
  context.lineWidth = 2;
  context.textBaseline = "middle";
  context.textAlign = "center";
  if (artworkReady) context.drawImage(image, 0, 0, designSize, coverHeight);
  // Рамка обрамляет текст, оставляя обложку во всю ширину.
  context.beginPath();
  context.moveTo(42, coverHeight);
  context.lineTo(42, 1038);
  context.lineTo(1038, 1038);
  context.lineTo(1038, coverHeight);
  context.stroke();

  const layout = fitLayout(title || "Расписание богослужений",
    schedule || "Здесь появится ваше расписание", contentHeight, 46);

  if (layout) {
    context.textAlign = "left";
    const top = contentTop + (contentHeight - layout.titleHeight - layout.gap - layout.scheduleHeight) / 3;
    layout.titleLines.forEach((line, index) => {
      drawLine(line, layout.titleFonts, (designSize - line.width) / 2,
        top + (index + 0.5) * layout.titleSpacing);
    });
    const titleEnd = top + layout.titleHeight;
    context.fillStyle = "#bfa57b";
    context.fillRect(498, titleEnd + layout.gap / 2 - 1, 84, 2);

    for (const column of layout.columns) {
      let y = titleEnd + layout.gap;
      for (const row of column.rows) {
        row.lines.forEach((line, index) => {
          drawLine(line, layout.fonts, column.x, y + (index + 0.5) * layout.spacing);
        });
        y += row.height;
      }
    }
  } else {
    context.font = `36px ${serif}`;
    context.fillStyle = "#8a3525";
    context.fillText("Текст не помещается на афише.", designSize / 2, contentTop + contentHeight / 2);
  }

  const error = !layout ? "Текст слишком длинный для одной афиши. Разделите расписание на несколько публикаций."
    : artwork.failed ? "Не удалось загрузить изображение для афиши. Проверьте папку assets и обновите страницу."
    : "";
  previewError.hidden = !error;
  if (previewError.textContent !== error) previewError.textContent = error;
  poster.setAttribute("aria-label", layout
    ? ["Афиша", "Оленинский приход", templeName, title, schedule].filter(Boolean).join(". ")
    : "Предпросмотр афиши. Текст не помещается.");
  canDownload = Boolean(layout && artworkReady && title && schedule);
  downloadLink.setAttribute("aria-disabled", String(!canDownload));
  if (canDownload) downloadLink.href = "#download";
  else downloadLink.removeAttribute("href");
  exportHelp.hidden = true;
  exportHelp.open = false;
  exportImage.removeAttribute("src");
  exportStatus.textContent = title && schedule ? "" : "Заполните заголовок и расписание, чтобы скачать афишу.";
}

function downloadPoster(event) {
  if (!canDownload) {
    event.preventDefault();
    return;
  }

  let png;
  try {
    // Ссылка должна получить PNG во время исходного нажатия на «Скачать».
    png = poster.toDataURL("image/png");
    if (!png.startsWith("data:image/png;")) throw new Error("Canvas не вернул PNG.");
  } catch (error) {
    event.preventDefault();
    exportHelp.hidden = true;
    exportImage.removeAttribute("src");
    downloadLink.href = "#download";
    console.error("Canvas не удалось сохранить в PNG.", error);
    exportStatus.textContent = error.name === "SecurityError"
      ? "Браузер заблокировал создание PNG. Откройте редактор через локальный сервер и повторите."
      : "Не удалось создать PNG. Обновите страницу и попробуйте снова.";
    return;
  }

  exportImage.src = png;
  exportHelp.hidden = false;
  if (!("download" in downloadLink)) {
    event.preventDefault();
    exportStatus.textContent = "В этом браузере сохраните PNG через меню изображения.";
    exportHelp.open = true;
    return;
  }

  downloadLink.href = png;
  downloadLink.download = `afisha-${temple.value}.png`;
  exportStatus.textContent = "Если файл не появился в загрузках, откройте PNG ниже и сохраните изображение вручную.";
}

function loadArtwork() {
  const images = Object.values(artworkByTemple);

  function setSources(localImages) {
    for (const artwork of images) {
      const { image, path } = artwork;
      const src = localImages ? localImages[path.split("?")[0]] : path;
      image.addEventListener("load", renderPoster, { once: true });
      image.addEventListener("error", () => {
        artwork.failed = true;
        renderPoster();
      }, { once: true });
      if (src) image.src = src;
      else artwork.failed = true;
    }
    renderPoster();
  }

  if (location.protocol !== "file:") {
    setSources();
    return;
  }

  // Те же байты в виде data URL сохраняют доступ к Canvas при открытии через file://.
  const source = document.createElement("script");
  source.src = "./assets/poster-images-file.js";
  source.addEventListener("load", () => {
    setSources(source.posterImages || {});
    source.remove();
  }, { once: true });
  source.addEventListener("error", () => setSources({}), { once: true });
  document.head.append(source);
}

if (context) {
  posterFields.addEventListener("input", renderPoster);
  titleField.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && canDownload) {
      event.preventDefault();
      downloadLink.click();
    }
  });
  downloadLink.addEventListener("click", downloadPoster);
  downloadLink.addEventListener("keydown", (event) => {
    if (event.key === " ") {
      event.preventDefault();
      downloadLink.click();
    }
  });
  renderPoster();
  loadArtwork();
} else {
  exportStatus.textContent = "Этот браузер не поддерживает создание афиш.";
}

if ("serviceWorker" in navigator && window.isSecureContext && location.protocol !== "file:") {
  navigator.serviceWorker.register("./service-worker.js").catch((error) => {
    console.warn("Не удалось включить автономный режим.", error);
  });
}
