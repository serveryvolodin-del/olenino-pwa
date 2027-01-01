"use strict";

(() => {
  const section = document.querySelector(".schedule-archive");
  if (!section) return;

  const fields = document.querySelector("#poster-fields");
  const temple = document.querySelector("#temple");
  const title = document.querySelector("#poster-title");
  const schedule = document.querySelector("#schedule");
  const saveButton = document.querySelector("#schedule-save");
  const newButton = document.querySelector("#schedule-new");
  const saveStatus = document.querySelector("#schedule-save-status");
  const archiveStatus = document.querySelector("#schedule-archive-status");
  const archiveList = document.querySelector("#schedule-archive-list");
  const dateFormat = new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short" });

  let database;
  let activeRecord = null;
  let busy = false;

  const readFields = () => ({ temple: temple.value, title: title.value, schedule: schedule.value });
  let baseline = readFields();

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const scope = new URL(".", location.href).pathname;
      const request = indexedDB.open(`my-parish-schedule-archive:${scope}`, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("schedules", { keyPath: "id", autoIncrement: true });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Закройте другие вкладки приложения и обновите страницу."));
    });
  }

  function query(mode, run) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("schedules", mode);
      const store = transaction.objectStore("schedules");
      let failure;
      const request = run(store, (message) => {
        failure = new Error(message);
        transaction.abort();
      });
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(failure || transaction.error || new Error("Сбой хранилища."));
    });
  }

  function setWorking(value) {
    busy = value;
    saveButton.disabled = value || !database;
    newButton.disabled = value;
    archiveList.inert = value;
    temple.disabled = value;
    title.readOnly = schedule.readOnly = value;
  }

  async function perform(action, status) {
    if (busy || !database) return;
    setWorking(true);
    status.textContent = "";
    try {
      await action();
    } catch (error) {
      status.textContent = error.name === "QuotaExceededError" ? "Хранилище заполнено."
        : error.message || "Не удалось выполнить действие.";
    } finally {
      setWorking(false);
    }
  }

  function canReplaceEditor() {
    const current = readFields();
    return Object.keys(current).every((key) => current[key] === baseline[key])
      || window.confirm("Открыть другое расписание? Несохранённые изменения будут потеряны.");
  }

  function fillEditor(record) {
    temple.value = record?.temple ?? temple.value;
    title.value = record?.title ?? "";
    schedule.value = record?.schedule ?? "";
    baseline = readFields();
    activeRecord = record;
    fields.dispatchEvent(new Event("input"));
  }

  async function renderArchive() {
    const records = await query("readonly", (store) => store.getAll());
    records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
    archiveList.replaceChildren(...records.map((record) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-list-item";
      const label = document.createElement("strong");
      label.textContent = record.title.trim();
      const meta = document.createElement("span");
      const templeName = [...temple.options].find((option) => option.value === record.temple)?.text;
      meta.textContent = `${templeName} · ${dateFormat.format(new Date(record.updatedAt))}`;
      button.append(label, meta);
      button.addEventListener("click", async () => {
        if (busy || !canReplaceEditor()) return;
        let opened = false;
        await perform(async () => {
          const current = await query("readonly", (store) => store.get(record.id));
          if (!current) throw new Error("Расписание больше не доступно.");
          fillEditor(current);
          saveStatus.textContent = "Расписание открыто из архива.";
          opened = true;
        }, archiveStatus);
        if (opened) title.focus();
      });
      item.append(button);
      return item;
    }));
    archiveStatus.textContent = records.length ? "" : "Сохранённых расписаний пока нет.";
  }

  fields.addEventListener("input", () => { saveStatus.textContent = ""; });

  newButton.addEventListener("click", () => {
    if (busy || !canReplaceEditor()) return;
    fillEditor(null);
    title.focus();
  });

  saveButton.addEventListener("click", () => perform(async () => {
    const draft = readFields();
    if (!draft.title.trim() || !draft.schedule.trim()) {
      throw new Error("Заполните заголовок и расписание, чтобы сохранить запись.");
    }

    const previous = activeRecord;
    const record = {
      ...draft, revision: (previous?.revision ?? 0) + 1, updatedAt: new Date().toISOString()
    };
    if (previous) {
      record.id = previous.id;
      await query("readwrite", (store, abort) => {
        const request = store.get(record.id);
        request.onsuccess = () => {
          if (request.result?.revision !== previous.revision) {
            abort("Расписание изменилось в другой вкладке. Скопируйте свой текст и откройте запись заново.");
            return;
          }
          store.put(record);
        };
        return request;
      });
    } else {
      record.id = await query("readwrite", (store) => store.add(record));
    }

    activeRecord = record;
    baseline = draft;
    saveStatus.textContent = previous ? "Расписание обновлено в архиве." : "Расписание сохранено в архиве.";
    try {
      await renderArchive();
    } catch {
      archiveStatus.textContent = "Не удалось обновить архив. Обновите страницу.";
    }
  }, saveStatus));

  openDatabase().then(async (opened) => {
    database = opened;
    opened.onversionchange = () => {
      opened.close();
      database = null;
      saveButton.disabled = true;
      archiveStatus.textContent = "Хранилище обновлено. Перезагрузите страницу.";
    };
    await renderArchive();
    setWorking(false);
  }).catch((error) => {
    database?.close();
    database = null;
    saveButton.disabled = true;
    archiveStatus.textContent = "Архив недоступен. Вы можете подготовить и скачать PNG.";
    if (error.message.includes("другие вкладки")) archiveStatus.textContent += ` ${error.message}`;
  });
})();
