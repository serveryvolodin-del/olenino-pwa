"use strict";

(() => {
  const archive = document.querySelector(".schedule-archive");
  if (!archive) return;

  const editor = document.querySelector("#schedule-editor");
  const formHeading = document.querySelector("#form-heading");
  const archiveHeading = document.querySelector("#schedule-archive-heading");
  const fields = document.querySelector("#poster-fields");
  const temple = document.querySelector("#temple");
  const title = document.querySelector("#poster-title");
  const serviceDate = document.querySelector("#schedule-date");
  const schedule = document.querySelector("#schedule");
  const saveButton = document.querySelector("#schedule-save");
  const editButton = document.querySelector("#schedule-edit");
  const newButton = document.querySelector("#schedule-new");
  const archiveButton = document.querySelector("#schedule-archive-open");
  const backButton = document.querySelector("#schedule-back");
  const saveStatus = document.querySelector("#schedule-save-status");
  const archiveStatus = document.querySelector("#schedule-archive-status");
  const archiveList = document.querySelector("#schedule-archive-list");
  const dayFormat = new Intl.DateTimeFormat("ru", { dateStyle: "long", timeZone: "UTC" });
  const timestampFormat = new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short" });

  let database;
  let activeRecord = null;
  let busy = false;
  let viewing = false;

  const readFields = () => ({
    temple: temple.value, title: title.value, serviceDate: serviceDate.value, schedule: schedule.value
  });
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

  const getRecord = (id) => query("readonly", (store) => store.get(id));

  function changeRecord(record, change) {
    return query("readwrite", (store, abort) => {
      const request = store.get(record.id);
      request.onsuccess = () => {
        if (request.result?.revision !== record.revision) {
          abort("Расписание изменилось в другой вкладке. Откройте свежую запись из архива.");
          return;
        }
        change(store);
      };
      return request;
    });
  }

  function syncControls() {
    saveButton.hidden = viewing;
    saveButton.disabled = busy || !database;
    editButton.hidden = !viewing;
    editButton.disabled = busy;
    newButton.disabled = archiveButton.disabled = backButton.disabled = busy;
    archiveList.inert = busy;
    temple.disabled = busy || viewing;
    title.readOnly = serviceDate.readOnly = schedule.readOnly = busy || viewing;
  }

  async function perform(action, status) {
    if (busy || !database) return;
    busy = true;
    syncControls();
    status.textContent = "";
    try {
      await action();
    } catch (error) {
      status.textContent = error.name === "QuotaExceededError" ? "Хранилище заполнено."
        : error.message || "Не удалось выполнить действие.";
    } finally {
      busy = false;
      syncControls();
    }
  }

  function hasDraft() {
    const current = readFields();
    return Object.keys(current).some((key) => current[key] !== baseline[key]);
  }

  function canReplaceEditor() {
    return !hasDraft() || window.confirm("Открыть другое расписание? Несохранённые изменения будут потеряны.");
  }

  function setMode(readOnly) {
    viewing = readOnly;
    formHeading.textContent = viewing ? "Просмотр расписания"
      : activeRecord ? "Редактирование расписания" : "Составление расписания";
    syncControls();
  }

  function fillEditor(record, readOnly = false) {
    temple.value = record?.temple ?? temple.value;
    title.value = record?.title ?? "";
    serviceDate.value = record?.serviceDate ?? "";
    schedule.value = record?.schedule ?? "";
    baseline = readFields();
    activeRecord = record?.id ? record : null;
    if (record && !activeRecord) baseline = { ...baseline, title: "" };
    setMode(readOnly);
    fields.dispatchEvent(new Event("input"));
  }

  function showEditor() {
    archive.hidden = true;
    editor.hidden = false;
    formHeading.focus();
  }

  function timestamp(label, value, format, parsed) {
    const row = document.createElement("span");
    const time = document.createElement("time");
    time.dateTime = value;
    time.textContent = format.format(parsed);
    row.append(label, time);
    return row;
  }

  function actionButton(label, titleText, handler, danger = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = danger ? "note-button note-button-danger" : "note-button";
    button.textContent = label;
    button.setAttribute("aria-label", `${label} «${titleText}»`);
    button.addEventListener("click", handler);
    return button;
  }

  async function renderArchive() {
    const records = await query("readonly", (store) => store.getAll());
    records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
    archiveList.replaceChildren(...records.map((record) => {
      const item = document.createElement("li");
      item.className = "report-card";
      item.dataset.scheduleId = String(record.id);
      const titleText = record.title.trim();
      const open = document.createElement("button");
      open.type = "button";
      open.className = "report-open";
      open.setAttribute("aria-label", `Открыть «${titleText}»`);
      const label = document.createElement("strong");
      label.textContent = titleText;
      const place = document.createElement("span");
      place.textContent = [...temple.options].find((option) => option.value === record.temple)?.text
        || record.temple;
      open.append(label, place);
      if (record.serviceDate) {
        open.append(timestamp("Богослужение — ", record.serviceDate, dayFormat,
          new Date(`${record.serviceDate}T00:00:00Z`)));
      } else {
        const missing = document.createElement("span");
        missing.textContent = "Дата богослужения не указана";
        open.append(missing);
      }
      open.append(timestamp("Сохранено — ", record.updatedAt, timestampFormat, new Date(record.updatedAt)));
      open.addEventListener("click", () => openSaved(record.id));
      const actions = document.createElement("div");
      actions.className = "note-actions";
      actions.append(
        actionButton("Дублировать", titleText, () => duplicate(record.id)),
        actionButton("Удалить", titleText, () => remove(record), true)
      );
      item.append(open, actions);
      return item;
    }));
    archiveStatus.textContent = records.length ? "" : "Сохранённых расписаний пока нет.";
  }

  async function refreshArchive() {
    try {
      await renderArchive();
      return true;
    } catch {
      archiveStatus.textContent = "Не удалось загрузить список расписаний. Попробуйте открыть архив снова.";
      return false;
    }
  }

  async function openSaved(id) {
    if (busy || !canReplaceEditor()) return;
    await perform(async () => {
      const record = await getRecord(id);
      if (!record) throw new Error("Расписание больше не доступно.");
      fillEditor(record, true);
      showEditor();
    }, archiveStatus);
  }

  async function duplicate(id) {
    if (busy || !canReplaceEditor()) return;
    await perform(async () => {
      const source = await getRecord(id);
      if (!source) throw new Error("Расписание больше не доступно.");
      const suffix = " — копия";
      const copyTitle = source.title.trim().slice(0, title.maxLength - suffix.length)
        .replace(/[\uD800-\uDBFF]$/u, "").trimEnd() + suffix;
      const copy = {
        temple: source.temple, title: copyTitle,
        serviceDate: source.serviceDate ?? "", schedule: source.schedule
      };

      if (copy.serviceDate) {
        copy.revision = 1;
        copy.updatedAt = new Date().toISOString();
        copy.id = await query("readwrite", (store) => store.add(copy));
        fillEditor(copy);
        saveStatus.textContent = "Копия сохранена в архиве. Её можно редактировать.";
      } else {
        // Old records have no archive date. Let the user supply it before saving the copy.
        fillEditor(copy);
        saveStatus.textContent = "Укажите дату богослужения и сохраните копию.";
      }
      showEditor();
    }, archiveStatus);
  }

  async function remove(record) {
    if (busy || !window.confirm(`Удалить расписание «${record.title.trim()}» из архива?`)) return;
    await perform(async () => {
      await changeRecord(record, (store) => store.delete(record.id));
      const deletingOpenRecord = activeRecord?.id === record.id;
      if (deletingOpenRecord) {
        if (hasDraft()) {
          activeRecord = null;
          setMode(false);
          saveStatus.textContent = "Изменения остались в редакторе. Их можно сохранить как новое расписание.";
        } else {
          fillEditor(null);
        }
      }
      const refreshed = await refreshArchive();
      archiveStatus.textContent = refreshed ? "Расписание удалено из архива."
        : `Расписание удалено. ${archiveStatus.textContent}`;
      archiveHeading.focus();
    }, archiveStatus);
  }

  fields.addEventListener("input", () => { saveStatus.textContent = ""; });

  archiveButton.addEventListener("click", () => {
    editor.hidden = true;
    archive.hidden = false;
    archiveHeading.focus();
    if (database) perform(refreshArchive, archiveStatus);
  });

  backButton.addEventListener("click", showEditor);
  newButton.addEventListener("click", () => {
    if (busy || !canReplaceEditor()) return;
    fillEditor(null);
    showEditor();
    title.focus();
  });
  editButton.addEventListener("click", () => {
    setMode(false);
    title.focus();
  });

  window.addEventListener("beforeunload", (event) => {
    if (!hasDraft()) return;
    event.preventDefault();
    event.returnValue = "";
  });

  saveButton.addEventListener("click", () => {
    if (viewing || busy || !database) return;
    const draft = readFields();
    if (!draft.title.trim() || !draft.schedule.trim()) {
      saveStatus.textContent = "Заполните заголовок и текст расписания.";
      return;
    }
    if (!serviceDate.validity.valid) {
      saveStatus.textContent = "Выберите дату богослужения для архива.";
      serviceDate.focus();
      serviceDate.reportValidity();
      return;
    }

    perform(async () => {
      const previous = activeRecord;
      const record = {
        ...draft, revision: (previous?.revision ?? 0) + 1, updatedAt: new Date().toISOString()
      };
      if (previous) {
        record.id = previous.id;
        await changeRecord(previous, (store) => store.put(record));
      } else {
        record.id = await query("readwrite", (store) => store.add(record));
      }
      activeRecord = record;
      baseline = draft;
      setMode(false);
      saveStatus.textContent = previous ? "Расписание обновлено в архиве." : "Расписание сохранено в архиве.";
      await refreshArchive();
    }, saveStatus);
  });

  openDatabase().then((opened) => {
    database = opened;
    opened.onversionchange = () => {
      opened.close();
      database = null;
      syncControls();
      archiveStatus.textContent = "Хранилище обновлено. Перезагрузите страницу.";
    };
    syncControls();
    if (!archive.hidden) perform(refreshArchive, archiveStatus);
  }).catch((error) => {
    archiveStatus.textContent = "Архив недоступен. Вы можете подготовить и скачать PNG.";
    if (error.message.includes("другие вкладки")) archiveStatus.textContent += ` ${error.message}`;
  });
})();
