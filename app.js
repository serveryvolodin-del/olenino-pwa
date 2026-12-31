"use strict";

const form = document.querySelector("#poster-form");
const temple = document.querySelector("#temple");
const titleField = document.querySelector("#poster-title");
const scheduleField = document.querySelector("#schedule");
const poster = document.querySelector("#poster");
const downloadButton = document.querySelector("#download");
const exportStatus = document.querySelector("#export-status");
const previewError = document.querySelector("#preview-error");
const context = poster.getContext("2d");

const designSize = 1080;
const textWidth = 848;
const serif = 'Georgia, "Times New Roman", serif';
const sans = 'system-ui, sans-serif';
const graphemes = new Intl.Segmenter("ru", { granularity: "grapheme" });
let canDownload = false;
let exporting = false;

function wrapText(text) {
  return text.split("\n").flatMap((paragraph) => {
    const lines = [];
    let line = "";

    for (const word of paragraph.trim().split(/\s+/u)) {
      const candidate = line ? `${line} ${word}` : word;
      if (context.measureText(candidate).width <= textWidth) {
        line = candidate;
        continue;
      }

      if (line) lines.push(line);
      line = "";
      // Переносим длинное слово по символам, если оно шире афиши.
      for (const { segment } of graphemes.segment(word)) {
        const next = line + segment;
        if (line && context.measureText(next).width > textWidth) {
          lines.push(line);
          line = segment;
        } else {
          line = next;
        }
      }
    }

    return [...lines, line];
  });
}

function fitLayout(title, schedule) {
  for (let step = 0; step <= 10; step++) {
    const titleSize = 86 - step * 4;
    const scheduleSize = 45 - step * 1.8;
    const titleFont = `bold ${titleSize}px ${serif}`;
    const scheduleFont = `${scheduleSize}px ${serif}`;
    const titleSpacing = titleSize * 1.16;
    const scheduleSpacing = scheduleSize * 1.36;

    context.font = titleFont;
    const titleLines = wrapText(title);
    context.font = scheduleFont;
    const scheduleLines = wrapText(schedule);
    const height = titleLines.length * titleSpacing
      + 92 + scheduleLines.length * scheduleSpacing;

    if (height <= 698) {
      return { titleLines, scheduleLines, titleFont, scheduleFont, titleSpacing, scheduleSpacing, height };
    }
  }

  return null;
}

function drawLines(lines, font, color, y, spacing) {
  context.font = font;
  context.fillStyle = color;
  for (const line of lines) {
    context.fillText(line, designSize / 2, y + spacing / 2);
    y += spacing;
  }
  return y;
}

function renderPoster() {
  const title = titleField.value.trim();
  const schedule = scheduleField.value.trim();
  const templeName = temple.selectedOptions[0].textContent;
  const scale = poster.width / designSize;

  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.fillStyle = "#f6f0e2";
  context.fillRect(0, 0, designSize, designSize);
  context.strokeStyle = "#b49a67";
  context.lineWidth = 2;
  context.strokeRect(48, 48, 984, 984);
  context.textAlign = "center";
  context.textBaseline = "middle";

  drawLines(["Оленинский приход"], `26px ${sans}`, "#6b5228", 89, 36);
  drawLines([templeName], `32px ${serif}`, "#433427", 134, 40);

  const layout = fitLayout(title || "Расписание богослужений",
    schedule || "Здесь появится ваше расписание");

  if (layout) {
    const top = 200 + (758 - layout.height) / 2;
    const titleEnd = drawLines(layout.titleLines, layout.titleFont, "#30261e",
      top, layout.titleSpacing);
    context.fillStyle = "#b49a67";
    context.fillRect(502, titleEnd + 45, 76, 2);
    drawLines(layout.scheduleLines, layout.scheduleFont, "#433427",
      titleEnd + 92, layout.scheduleSpacing);
  } else {
    drawLines(["Текст не помещается на афише."], `36px ${serif}`, "#8a3525", 510, 60);
  }

  previewError.hidden = Boolean(layout);
  poster.setAttribute("aria-label", layout
    ? ["Афиша", "Оленинский приход", templeName, title, schedule].filter(Boolean).join(". ")
    : "Предпросмотр афиши. Текст не помещается.");
  canDownload = Boolean(layout && title && schedule);
  downloadButton.disabled = !canDownload || exporting;
  exportStatus.textContent = title && schedule ? "" : "Заполните заголовок и расписание, чтобы скачать афишу.";
}

function downloadPoster(event) {
  event.preventDefault();
  if (!canDownload || exporting) return;

  exporting = true;
  downloadButton.disabled = true;
  const filename = `afisha-${temple.value}.png`;

  poster.toBlob((blob) => {
    exporting = false;
    downloadButton.disabled = !canDownload;

    if (!blob) {
      exportStatus.textContent = "Не удалось создать PNG. Попробуйте ещё раз.";
      return;
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    exportStatus.textContent = "PNG передан браузеру для скачивания.";
  }, "image/png");
}

if (context) {
  form.addEventListener("input", renderPoster);
  form.addEventListener("submit", downloadPoster);
  renderPoster();
} else {
  exportStatus.textContent = "Этот браузер не поддерживает создание афиш.";
}

if ("serviceWorker" in navigator && window.isSecureContext && location.protocol !== "file:") {
  navigator.serviceWorker.register("./service-worker.js").catch((error) => {
    console.warn("Не удалось включить автономный режим.", error);
  });
}
