"use strict";

(() => {
  const size = 1080;
  const exportSize = 2160;
  const maxPhotos = 4;
  const area = { x: 52, y: 198, width: 976, height: 830 };
  const gap = 12;
  const column = (area.width - gap) / 2;
  const row = (area.height - gap) / 2;
  const featured = 550;
  const templates = [
    [area],
    [
      { ...area, width: column },
      { ...area, x: area.x + column + gap, width: column }
    ],
    [
      { ...area, width: featured },
      { ...area, x: area.x + featured + gap, width: area.width - featured - gap, height: row },
      { ...area, x: area.x + featured + gap, y: area.y + row + gap,
        width: area.width - featured - gap, height: row }
    ],
    [
      { ...area, width: column, height: row },
      { ...area, x: area.x + column + gap, width: column, height: row },
      { ...area, y: area.y + row + gap, width: column, height: row },
      { ...area, x: area.x + column + gap, y: area.y + row + gap, width: column, height: row }
    ]
  ];
  const serif = 'Georgia, "Times New Roman", serif';
  const dateFormat = new Intl.DateTimeFormat("ru", {
    dateStyle: "long", timeZone: "UTC"
  });
  const cleanText = (text) => text.trim().replace(/\s+/gu, " ");
  const clampOffset = (value) => Math.max(-1, Math.min(1, value));

  function cropGeometry(photo, frame) {
    const { width, height } = photo.image;
    const scale = Math.max(frame.width / width, frame.height / height) * photo.zoom;
    const drawWidth = width * scale;
    const drawHeight = height * scale;
    const travelX = Math.max(0, drawWidth - frame.width) / 2;
    const travelY = Math.max(0, drawHeight - frame.height) / 2;
    return {
      x: frame.x + (photo.x - 1) * travelX,
      y: frame.y + (photo.y - 1) * travelY,
      width: drawWidth,
      height: drawHeight,
      travelX,
      travelY
    };
  }

  function drawTitle(context, title) {
    context.font = `bold 54px ${serif}`;
    const width = context.measureText(title).width;
    let lines = [title];
    let longest = width;

    if (width > area.width * 1.24) {
      // Prefer a line break between words near the visual midpoint.
      const spaces = [...title.matchAll(/ /gu)];
      let split = 0;
      let best = Infinity;
      for (const { index } of spaces) {
        const difference = Math.abs(context.measureText(title.slice(0, index)).width - width / 2);
        if (difference < best) {
          split = index;
          best = difference;
        }
      }
      if (!split) {
        const letters = Array.from(title);
        split = letters.slice(0, Math.ceil(letters.length / 2)).join("").length;
      }
      lines = [title.slice(0, split).trimEnd(), title.slice(split).trimStart()];
      longest = Math.max(...lines.map((line) => context.measureText(line).width));
    }

    const fontSize = Math.max(22, Math.min(54, Math.floor(54 * area.width / longest)));
    context.font = `bold ${fontSize}px ${serif}`;
    context.fillStyle = "#34291e";
    const lineHeight = fontSize * 1.08;
    lines.forEach((line, index) => {
      const y = 124 + (index - (lines.length - 1) / 2) * lineHeight;
      context.fillText(line, area.x, y, area.width);
    });
  }

  function drawReport(context, resolution, data, frames, photos, selected = -1) {
    const scale = resolution / size;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#fbf3e5";
    context.fillRect(0, 0, size, size);

    context.textBaseline = "middle";
    context.textAlign = "left";
    context.fillStyle = "#73552f";
    context.font = "600 25px system-ui, sans-serif";
    if (data.temple) {
      context.fillText(data.temple, area.x, 49, data.date ? area.width - 285 : area.width);
    }
    if (data.date) {
      context.textAlign = "right";
      context.fillText(data.date, size - area.x, 49, 260);
      context.textAlign = "left";
    }
    drawTitle(context, data.event || "Приходской фотоотчёт");

    frames.forEach((frame, index) => {
      const photo = photos[index];
      const { x, y, width, height } = frame;
      if (photo) {
        const crop = cropGeometry(photo, frame);
        context.save();
        context.beginPath();
        context.rect(x, y, width, height);
        context.clip();
        context.drawImage(photo.image, crop.x, crop.y, crop.width, crop.height);
        context.restore();
      } else {
        context.fillStyle = "#eee1c9";
        context.fillRect(x, y, width, height);
        context.fillStyle = "#73552f";
        context.font = "24px system-ui, sans-serif";
        context.textAlign = "center";
        context.fillText(`Фото ${index + 1}`, x + width / 2, y + height / 2);
        context.textAlign = "left";
      }
      if (index === selected && photo) {
        context.lineWidth = 5;
        context.strokeStyle = "#fff8e9";
        context.strokeRect(x + 3, y + 3, width - 6, height - 6);
        context.lineWidth = 2;
        context.strokeStyle = "#73552f";
        context.strokeRect(x + 6, y + 6, width - 12, height - 12);
      }
    });
  }

  async function loadPhoto(file) {
    if (file.type === "image/svg+xml" || /\.svgz?$/iu.test(file.name)) {
      throw new Error("Выберите фотографию в растровом формате.");
    }

    const url = URL.createObjectURL(file);
    try {
      // The browser decodes the local image and applies its orientation metadata.
      const source = new Image();
      await new Promise((resolve, reject) => {
        source.onload = resolve;
        source.onerror = () => reject(new Error("Браузер не смог открыть этот формат."));
        source.src = url;
      });

      const width = source.naturalWidth;
      const height = source.naturalHeight;
      if (!width || !height) throw new Error("Не удалось определить размер фотографии.");

      // Limit working copies while keeping enough pixels for full-size export.
      const scale = Math.min(1, 4096 / Math.max(width, height), Math.sqrt(6_000_000 / (width * height)));
      const image = document.createElement("canvas");
      image.width = Math.max(1, Math.floor(width * scale));
      image.height = Math.max(1, Math.floor(height * scale));
      const context = image.getContext("2d");
      if (!context) throw new Error("Недостаточно памяти для обработки фотографии.");
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, image.width, image.height);
      return { image, name: file.name, zoom: 1, x: 0, y: 0 };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function releasePhoto(photo) {
    photo.image.width = 0;
    photo.image.height = 0;
  }

  function setup() {
    const byId = (id) => document.getElementById(id);
    const preview = byId("photo-preview");
    const context = preview.getContext("2d");
    if (!context) {
      byId("photo-init-status").textContent = "Этот браузер не поддерживает создание фотоотчётов.";
      return;
    }

    const settings = byId("photo-settings");
    const temple = byId("photo-temple");
    const eventTitle = byId("photo-event");
    const date = byId("photo-date");
    const template = byId("photo-template");
    const add = byId("photo-add");
    const filesInput = byId("photo-files");
    const uploadStatus = byId("photo-upload-status");
    const countStatus = byId("photo-count");
    const crop = byId("photo-crop");
    const slotGroup = byId("photo-slots");
    const zoom = byId("photo-zoom");
    const zoomValue = byId("photo-zoom-value");
    const positionX = byId("photo-x");
    const positionY = byId("photo-y");
    const replace = byId("photo-replace");
    const replaceInput = byId("photo-replace-file");
    const remove = byId("photo-remove");
    const download = byId("photo-download");
    const exportStatus = byId("photo-export-status");
    const exportHelp = byId("photo-export-help");
    const exportImage = byId("photo-export-image");

    const photos = [];
    let selected = -1;
    let loading = false;
    let manualTemplate = false;
    let queued = false;
    let drag = null;

    const frames = () => templates[Number(template.value) - 1];
    const canExport = () => !loading && photos.length >= frames().length;

    function reportData() {
      const parsed = new Date(`${date.value}T00:00:00Z`);
      return {
        temple: cleanText(temple.value),
        event: cleanText(eventTitle.value),
        date: Number.isFinite(parsed.getTime()) ? dateFormat.format(parsed) : ""
      };
    }

    function queuePreview() {
      if (queued) return;
      queued = true;
      window.requestAnimationFrame(() => {
        queued = false;
        drawReport(context, preview.width, reportData(), frames(), photos, selected);
      });
    }

    function invalidateExport() {
      if (!exportHelp.hidden) {
        exportHelp.hidden = true;
        exportHelp.open = false;
        exportImage.removeAttribute("src");
      }
      const ready = canExport();
      download.setAttribute("aria-disabled", String(!ready));
      if (ready) download.href = "#photo-download";
      else download.removeAttribute("href");
      const missing = frames().length - photos.length;
      const message = loading ? "Обработка фотографий…"
        : missing > 0 ? `Заполните все места шаблона. Свободных мест: ${missing}.` : "";
      if (exportStatus.textContent !== message) exportStatus.textContent = message;
    }

    function syncCropControls() {
      const photo = photos[selected];
      if (!photo) return;
      const geometry = cropGeometry(photo, frames()[selected]);
      zoom.value = String(Math.round(photo.zoom * 100));
      zoomValue.value = `${zoom.value} %`;
      positionX.value = String(Math.round(photo.x * 100));
      positionY.value = String(Math.round(photo.y * 100));
      positionX.disabled = geometry.travelX < 0.01;
      positionY.disabled = geometry.travelY < 0.01;
    }

    function selectPhoto(index) {
      selected = index;
      for (const [slot, button] of slotButtons.entries()) {
        button.setAttribute("aria-pressed", String(slot === selected));
      }
      syncCropControls();
      queuePreview();
    }

    const slotButtons = templates[maxPhotos - 1].map((_, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-button";
      button.textContent = `Фото ${index + 1}`;
      button.addEventListener("click", () => selectPhoto(index));
      slotGroup.append(button);
      return button;
    });

    function refresh() {
      const capacity = frames().length;
      const visible = Math.min(capacity, photos.length);
      selected = visible ? Math.max(0, Math.min(selected, visible - 1)) : -1;
      crop.hidden = visible === 0;
      preview.classList.toggle("photo-preview-draggable", visible > 0);
      add.disabled = loading || photos.length >= maxPhotos;
      template.disabled = replace.disabled = remove.disabled = loading;
      for (const [slot, button] of slotButtons.entries()) {
        button.hidden = slot >= visible;
        const photo = photos[slot];
        if (photo) button.setAttribute("aria-label", `Фото ${slot + 1} — ${photo.name}`);
      }
      countStatus.textContent = photos.length
        ? `Загружено: ${photos.length} из ${maxPhotos}. В шаблоне: ${visible} из ${capacity}.`
        : "Загрузите от 1 до 4 фотографий с устройства.";
      selectPhoto(selected);
      invalidateExport();
    }

    function queueEdit() {
      syncCropControls();
      invalidateExport();
      queuePreview();
    }

    async function importFiles(files, replaceIndex = -1) {
      if (!files.length || loading) return;
      loading = true;
      drag = null;
      uploadStatus.textContent = "Обработка фотографий…";
      refresh();
      const capacity = replaceIndex >= 0 ? 1 : maxPhotos - photos.length;
      const chosen = files.slice(0, capacity);
      const issues = [];
      let added = 0;

      for (const file of chosen) {
        try {
          const photo = await loadPhoto(file);
          if (replaceIndex >= 0) {
            releasePhoto(photos[replaceIndex]);
            photos[replaceIndex] = photo;
            selected = replaceIndex;
          } else {
            if (!added) selected = photos.length;
            photos.push(photo);
          }
          added++;
        } catch (error) {
          issues.push(`«${file.name}»: ${error.message || "не удалось открыть фотографию."}`);
        }
      }

      if (chosen.length < files.length) issues.push("Можно добавить не более четырёх фотографий.");
      if (!manualTemplate && photos.length) template.value = String(photos.length);
      loading = false;
      refresh();
      uploadStatus.textContent = issues.length ? issues.join(" ") : "Фотографии готовы к кадрированию.";
    }

    add.addEventListener("click", () => filesInput.click());
    replace.addEventListener("click", () => replaceInput.click());
    for (const [input, replacing] of [[filesInput, false], [replaceInput, true]]) {
      input.addEventListener("change", () => {
        const files = [...input.files];
        input.value = "";
        importFiles(files, replacing ? selected : -1);
      });
    }

    template.addEventListener("change", () => {
      manualTemplate = true;
      drag = null;
      refresh();
    });
    remove.addEventListener("click", () => {
      releasePhoto(photos.splice(selected, 1)[0]);
      drag = null;
      if (!manualTemplate) template.value = String(photos.length || 1);
      uploadStatus.textContent = "";
      refresh();
      (photos[selected] ? slotButtons[selected] : add).focus();
    });

    for (const input of [temple, eventTitle, date]) {
      input.addEventListener("input", () => {
        invalidateExport();
        queuePreview();
      });
    }
    for (const [input, property] of [[zoom, "zoom"], [positionX, "x"], [positionY, "y"]]) {
      input.addEventListener("input", () => {
        photos[selected][property] = Number(input.value) / 100;
        queueEdit();
      });
    }
    byId("photo-reset").addEventListener("click", () => {
      const photo = photos[selected];
      photo.zoom = 1;
      photo.x = photo.y = 0;
      queueEdit();
    });

    function previewPoint(event) {
      const rect = preview.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) * size / rect.width,
        y: (event.clientY - rect.top) * size / rect.height
      };
    }

    preview.addEventListener("pointerdown", (event) => {
      if (loading || !event.isPrimary || event.button !== 0) return;
      const point = previewPoint(event);
      const index = frames().findIndex((frame) => point.x >= frame.x && point.x < frame.x + frame.width
        && point.y >= frame.y && point.y < frame.y + frame.height);
      const photo = photos[index];
      if (!photo) return;
      selectPhoto(index);
      drag = { id: event.pointerId, point, photo, index, x: photo.x, y: photo.y };
      preview.setPointerCapture(event.pointerId);
    });
    preview.addEventListener("pointermove", (event) => {
      if (loading || !drag || drag.id !== event.pointerId || photos[drag.index] !== drag.photo) return;
      const { photo, index, point, x, y } = drag;
      const position = previewPoint(event);
      const { travelX, travelY } = cropGeometry(photo, frames()[index]);
      if (travelX > 0.01) photo.x = clampOffset(x + (position.x - point.x) / travelX);
      if (travelY > 0.01) photo.y = clampOffset(y + (position.y - point.y) / travelY);
      queueEdit();
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      preview.addEventListener(type, (event) => { if (drag?.id === event.pointerId) drag = null; });
    }

    download.addEventListener("click", (event) => {
      if (!canExport()) {
        event.preventDefault();
        return;
      }
      const canvas = document.createElement("canvas");
      try {
        canvas.width = canvas.height = exportSize;
        const output = canvas.getContext("2d");
        if (!output) throw new Error("Canvas недоступен.");
        drawReport(output, exportSize, reportData(), frames(), photos);
        // Keep PNG creation in the press handler for mobile download permissions.
        const png = canvas.toDataURL("image/png");
        if (!png.startsWith("data:image/png;")) throw new Error("Canvas не вернул PNG.");
        exportImage.src = png;
        exportHelp.hidden = false;
        download.href = png;
        if ("download" in download) {
          exportStatus.textContent = "Если файл не появился в загрузках, сохраните изображение вручную.";
        } else {
          event.preventDefault();
          exportHelp.open = true;
          exportStatus.textContent = "Сохраните PNG через меню изображения.";
        }
      } catch {
        event.preventDefault();
        invalidateExport();
        exportStatus.textContent = "Не удалось создать PNG. Попробуйте открыть снимки меньшего размера.";
      } finally {
        canvas.width = canvas.height = 0;
      }
    });
    download.addEventListener("keydown", (event) => {
      if (event.key === " ") {
        event.preventDefault();
        download.click();
      }
    });

    settings.disabled = false;
    refresh();
  }

  setup();
})();
