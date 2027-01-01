"use strict";

const photoLibrary = (() => {
  const format = "my-parish-photo-reports";
  const version = 1;
  const newId = () => crypto.randomUUID();

  function open() {
    return new Promise((resolve, reject) => {
      const scope = new URL(".", location.href).pathname;
      const request = indexedDB.open(`my-parish-photo-reports:${scope}`, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("reports", { keyPath: "id" });
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Закройте другие вкладки приложения и обновите страницу."));
      request.onsuccess = () => resolve(request.result);
    });
  }

  function query(database, mode, read, update = (result) => result) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("reports", mode);
      const store = transaction.objectStore("reports");
      let result;
      let error;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(error || transaction.error || new Error("Сбой хранилища."));
      const request = read(store);
      request.onsuccess = () => {
        try {
          result = update(request.result, store);
        } catch (failure) {
          error = failure;
          transaction.abort();
        }
      };
    });
  }

  const get = (database, id) => query(database, "readonly", (store) => store.get(id));
  const list = (database) => query(database, "readonly", (store) => store.getAll());

  function save(database, report, previousRevision) {
    return query(database, "readwrite", (store) => store.get(report.id), (current, store) => {
      if ((current?.revision ?? null) !== previousRevision) {
        throw new DOMException("Отчёт изменён или удалён в другой вкладке. Сохраните изменения как новый отчёт.", "ConstraintError");
      }
      store.put(report);
    });
  }

  function remove(database, id, revision) {
    return query(database, "readwrite", (store) => store.get(id), (current, store) => {
      if (current?.revision !== revision) throw new Error("Отчёт изменён в другой вкладке.");
      store.delete(id);
    });
  }

  function encode(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function decode(value) {
    const match = typeof value === "string" && /^data:(image\/(?:png|webp|jpeg));base64,([A-Za-z0-9+/=]+)$/u.exec(value);
    if (!match) throw new Error("В копии есть фотография в неподдерживаемом формате.");
    return new Blob([Uint8Array.fromBase64 ? Uint8Array.fromBase64(match[2]) :
      Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0))], { type: match[1] });
  }

  async function backup(database) {
    const reports = [];
    for (const { cover, photos, ...report } of await list(database)) {
      reports.push({ ...report, photos: await Promise.all(photos.map(async ({ blob, ...photo }) =>
        ({ ...photo, data: await encode(blob) }))) });
    }
    const file = new Blob([JSON.stringify({ format, version, reports })], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `moy-prihod-fotootchety-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return reports.length;
  }

  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith("0000")) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  async function restore(database, file, inspectPhoto) {
    const backup = JSON.parse(await file.text());
    if (backup?.format !== format || backup.version !== version || !Array.isArray(backup.reports)) {
      throw new Error("Выберите резервную копию фотоотчётов приложения.");
    }
    const reports = [];
    const ids = new Set();
    for (const record of backup.reports) {
      const { id, revision, event, temple, date, template, photos } = record || {};
      if (typeof id !== "string" || !id || ids.has(id) || typeof revision !== "string" || !revision
        || typeof event !== "string" || !event.trim() || event.length > 140
        || typeof temple !== "string" || !temple.trim() || temple.length > 100 || !validDate(date)
        || !Array.isArray(photos) || photos.length < 1 || photos.length > 4
        || !Number.isInteger(template) || template < 1 || template > 4) {
        throw new Error("В копии есть некорректный фотоотчёт.");
      }
      let cover;
      const restored = [];
      for (const photo of photos) {
        const { name, zoom, x, y, data } = photo || {};
        if (typeof name !== "string" || !Number.isFinite(zoom) || zoom < 1 || zoom > 3
          || ![x, y].every((value) => Number.isFinite(value) && Math.abs(value) <= 1)) {
          throw new Error("В копии есть некорректные параметры кадрирования.");
        }
        const blob = decode(data);
        const thumbnail = await inspectPhoto(blob, !cover);
        cover ||= thumbnail;
        restored.push({ name, zoom, x, y, blob });
      }
      ids.add(id);
      reports.push({ id, revision, event, temple, date, template, photos: restored, cover });
    }

    return query(database, "readwrite", (store) => store.getAll(), (existing, store) => {
      const known = new Map(existing.map((report) => [report.id, report]));
      const revisions = new Set(existing.map((report) => report.revision));
      let added = 0;
      for (const report of reports) {
        if (revisions.has(report.revision)) continue;
        if (known.has(report.id)) report.id = newId();
        store.add(report);
        known.set(report.id, report);
        revisions.add(report.revision);
        added++;
      }
      return { added, skipped: reports.length - added };
    });
  }

  return { open, list, get, save, remove, backup, restore, newId, validDate };
})();
