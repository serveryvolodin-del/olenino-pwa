"use strict";

(() => {
  const backupFormat = "my-parish-notes";
  const backupVersion = 2;
  const maxBackupMiB = 8;
  const maxBackupNotes = 2000;
  const maxTextKiB = 256;
  const maxTextBatchMiB = 4;
  const maxTextFiles = 50;
  const dateFormat = new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short" });

  function openDatabase() {
    const scope = new URL(".", location.href).pathname;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(`my-parish-notebook:${scope}`, 2);
      request.onupgradeneeded = (event) => {
        if (event.oldVersion === 0) request.result.createObjectStore("notes", { keyPath: "id" });
        request.result.createObjectStore("folders", { keyPath: "id" });
      };
      request.onblocked = () => reject(new Error("Закройте другие вкладки приложения и обновите страницу."));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
  }

  function queryNotebook(database, mode, queries, update = (result) => result) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(Object.keys(queries), mode);
      const stores = {};
      const values = {};
      let remaining = Object.keys(queries).length;
      let result;
      let error;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(error || transaction.error || new Error("Хранилище недоступно."));
      for (const [name, query] of Object.entries(queries)) {
        const store = transaction.objectStore(name);
        stores[name] = store;
        const request = query(store);
        request.onsuccess = () => {
          values[name] = request.result;
          if (--remaining) return;
          try {
            result = update(values, stores);
          } catch (failure) {
            error = failure;
            transaction.abort();
          }
        };
      }
    });
  }

  function queryNotes(database, mode, query, update = (result) => result) {
    return queryNotebook(database, mode, { notes: query },
      ({ notes }, stores) => update(notes, stores.notes));
  }

  const getAll = (store) => store.getAll();

  function newId() {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)),
      (part) => part.toString(16).padStart(8, "0")).join("");
  }

  function newNote(title = "", text = "") {
    const now = new Date().toISOString();
    return { id: newId(), title, text, createdAt: now, updatedAt: now, pinned: false };
  }

  function isTimestamp(value) {
    return typeof value === "string" && Number.isFinite(Date.parse(value))
      && new Date(value).toISOString() === value;
  }

  function parseBackup(text) {
    let backup;
    try {
      backup = JSON.parse(text);
    } catch {
      throw new Error("Файл не содержит корректный JSON.");
    }
    if (backup?.format !== backupFormat || ![1, backupVersion].includes(backup.version) || !Array.isArray(backup.notes)) {
      throw new Error("Формат или версия резервной копии не поддерживается.");
    }
    if (backup.notes.length > maxBackupNotes) {
      throw new Error(`В одной резервной копии можно восстановить не более ${maxBackupNotes} записей.`);
    }
    const folders = backup.version === 1 ? [] : backup.folders;
    const folderIds = new Set();
    if (!Array.isArray(folders) || folders.some((folder) => {
      if (!folder || typeof folder.id !== "string" || !folder.id || folderIds.has(folder.id)
        || typeof folder.name !== "string" || !folder.name.trim() || folder.name.length > 80) return true;
      folderIds.add(folder.id);
      return false;
    })) throw new Error("В резервной копии есть некорректная папка.");
    const ids = new Set();
    const notes = backup.notes.map((note) => {
      if (!note || typeof note.id !== "string" || !note.id || ids.has(note.id)
        || typeof note.title !== "string" || typeof note.text !== "string"
        || !isTimestamp(note.createdAt) || !isTimestamp(note.updatedAt)
        || typeof note.pinned !== "boolean"
        || (backup.version === 2 && note.folderId != null && !folderIds.has(note.folderId))) {
        throw new Error("В резервной копии есть некорректная запись. Импорт отменён.");
      }
      ids.add(note.id);
      const { id, title, text: body, createdAt, updatedAt, pinned } = note;
      return { id, title, text: body, createdAt, updatedAt, pinned,
        folderId: backup.version === 2 ? note.folderId ?? null : null };
    });
    return { folders: folders.map(({ id, name }) => ({ id, name })), notes };
  }

  function sameNote(a, b) {
    return a.title === b.title && a.text === b.text && a.createdAt === b.createdAt
      && a.updatedAt === b.updatedAt && a.pinned === b.pinned
      && (a.folderId ?? null) === (b.folderId ?? null);
  }

  function mergeBackup(existing, incoming) {
    const byId = new Map(existing.map((note) => [note.id, note]));
    const reserved = new Set(incoming.map((note) => note.id));
    const additions = [];
    let conflicts = 0;
    for (const note of incoming) {
      const current = byId.get(note.id);
      if (current && (sameNote(current, note) || existing.some((copy) =>
        copy.id.startsWith(`${note.id}~`) && sameNote(copy, note)))) continue;

      let addition = note;
      if (current) {
        let id;
        do {
          id = `${note.id}~${newId()}`;
        } while (byId.has(id) || reserved.has(id));
        addition = { ...note, id };
        conflicts++;
      }
      byId.set(addition.id, addition);
      additions.push(addition);
    }
    return { additions, conflicts, skipped: incoming.length - additions.length };
  }

  function validateTextBatch(files) {
    if (files.length > maxTextFiles) {
      throw new Error(`За один раз можно импортировать не более ${maxTextFiles} файлов TXT.`);
    }
    let total = 0;
    for (const file of files) {
      if (file.size > maxTextKiB * 1024) {
        throw new Error(`Файл «${file.name}» превышает ${maxTextKiB} КиБ. Выберите файл меньшего размера.`);
      }
      total += file.size;
    }
    if (total > maxTextBatchMiB * 1024 ** 2) {
      throw new Error(`Общий размер выбранных TXT превышает ${maxTextBatchMiB} МиБ. Импортируйте файлы несколькими группами.`);
    }
  }

  async function importText(file) {
    if (!/\.txt$/iu.test(file.name) && file.type !== "text/plain") {
      throw new Error(`Выберите текстовый файл TXT. Не удалось импортировать «${file.name}».`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      text = new TextDecoder("utf-16le", { fatal: true }).decode(bytes);
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      text = new TextDecoder("utf-16be", { fatal: true }).decode(bytes);
    } else {
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        text = new TextDecoder("windows-1251").decode(bytes);
      }
    }
    if (text.includes("\0")) throw new Error(`Не удалось прочитать «${file.name}» как текст.`);
    return newNote(file.name.replace(/\.txt$/iu, ""), text);
  }

  function downloadBackup({ notes, folders }) {
    const backup = { format: backupFormat, version: backupVersion, notes, folders };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `moy-prihod-zametki-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function setup() {
    const byId = (id) => document.getElementById(id);
    const controls = byId("notes-controls");
    const search = byId("notes-search");
    const folderFilter = byId("notes-folder");
    if (!folderFilter) return;
    const noteFolder = byId("note-folder");
    const renameFolder = byId("folder-rename");
    const deleteFolder = byId("folder-delete");
    const list = byId("notes-list");
    const empty = byId("notes-empty");
    const status = byId("notes-status");
    const editor = byId("note-editor");
    const title = byId("note-title");
    const text = byId("note-text");
    const created = byId("note-created");
    const updated = byId("note-updated");
    const saveStatus = byId("note-save-status");
    const actionStatus = byId("note-action-status");
    const retry = byId("note-retry");
    const pin = byId("note-pin");
    const txtFile = byId("notes-txt-file");
    const jsonFile = byId("notes-json-file");
    const printPage = byId("note-print");

    let database;
    let notes;
    let folders;
    let activeId = null;
    let busy = false;
    let dirty = false;
    let pendingSave = Promise.resolve(true);

    const noteTitle = (title) => title.trim() || "Без названия";
    const readNotebook = () => queryNotebook(database, "readonly", { notes: getAll, folders: getAll });
    const loadNotebook = ({ notes: records, folders: directories }) => {
      notes = new Map(records.map((note) => [note.id, note]));
      folders = new Map(directories.map((folder) => [folder.id, folder]));
    };

    function renderFolders() {
      const counts = new Map();
      for (const note of notes.values()) {
        const id = note.folderId ?? "";
        counts.set(id, (counts.get(id) || 0) + 1);
      }
      const current = folderFilter.value;
      const sorted = [...folders.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"));
      folderFilter.replaceChildren(new Option(`Все заметки (${notes.size})`, ""),
        ...sorted.map(({ id, name }) => new Option(`${name} (${counts.get(id) || 0})`, id)));
      folderFilter.value = folders.has(current) ? current : "";
      renameFolder.hidden = deleteFolder.hidden = !folderFilter.value;
      noteFolder.replaceChildren(new Option("Вне папок", ""),
        ...sorted.map(({ id, name }) => new Option(name, id)));
      const activeFolder = notes.get(activeId)?.folderId;
      noteFolder.value = folders.has(activeFolder) ? activeFolder : "";
    }

    function renderList() {
      renderFolders();
      const needle = search.value.trim().toLocaleLowerCase("ru");
      const matching = [...notes.values()]
        .filter((note) => !folderFilter.value || note.folderId === folderFilter.value)
        .filter((note) => [noteTitle(note.title), note.text].some((value) => value.toLocaleLowerCase("ru").includes(needle)))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

      const focused = document.activeElement?.dataset.noteId;
      const items = matching.map((note) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "note-list-item";
        button.dataset.noteId = note.id;
        if (note.id === activeId) button.setAttribute("aria-current", "true");
        const label = document.createElement("strong");
        label.textContent = noteTitle(note.title);
        const info = document.createElement("span");
        info.textContent = `${note.pinned ? "Закреплена · " : ""}${dateFormat.format(new Date(note.updatedAt))}`;
        button.append(label, info);
        item.append(button);
        return item;
      });
      list.replaceChildren(...items);
      if (focused) {
        const button = items.find((item) => item.firstChild.dataset.noteId === focused)?.firstChild;
        (button || search).focus({ preventScroll: true });
      }
      empty.hidden = matching.length > 0;
      empty.textContent = needle ? "По этому запросу ничего не найдено." : "Заметок пока нет.";
    }

    function showMetadata(note) {
      for (const [element, value] of [[created, note.createdAt], [updated, note.updatedAt]]) {
        element.dateTime = value;
        element.textContent = dateFormat.format(new Date(value));
      }
      pin.setAttribute("aria-pressed", String(note.pinned));
    }

    function openNote(note, focusTarget = byId("note-editor-heading")) {
      activeId = note.id;
      dirty = false;
      pendingSave = Promise.resolve(true);
      title.value = note.title;
      text.value = note.text;
      title.readOnly = text.readOnly = false;
      saveStatus.textContent = "Сохранено на устройстве.";
      actionStatus.textContent = "";
      retry.hidden = true;
      showMetadata(note);
      editor.hidden = false;
      renderList();
      focusTarget.focus();
      editor.scrollIntoView({ block: "nearest" });
    }

    function updateNote(id, update) {
      return queryNotes(database, "readwrite", (store) => store.get(id), (note, store) => {
        if (!note) throw new Error("Эта заметка уже удалена в другой вкладке.");
        const changed = update(note);
        if (changed !== note) store.put(changed);
        return changed;
      });
    }

    function saveDraft() {
      const id = activeId;
      const draft = { title: title.value, text: text.value };
      dirty = true;
      retry.hidden = true;
      saveStatus.textContent = "Сохранение…";
      const save = updateNote(id, (note) => note.title === draft.title && note.text === draft.text
        ? note : { ...note, ...draft, updatedAt: new Date().toISOString() }).then((note) => {
        notes.set(id, note);
        if (pendingSave === save) {
          dirty = false;
          showMetadata(note);
          saveStatus.textContent = "Сохранено на устройстве.";
          renderList();
        }
        return true;
      }).catch((error) => {
        if (pendingSave === save) {
          retry.hidden = false;
          saveStatus.textContent = error.name === "QuotaExceededError"
            ? "Не удалось сохранить: хранилище заполнено."
            : `Не удалось сохранить заметку. ${error.message || ""}`.trim();
        }
        return false;
      });
      pendingSave = save;
    }

    async function perform(action, { feedback = status, allowUnsaved = false } = {}) {
      if (busy) return;
      busy = true;
      title.readOnly = text.readOnly = noteFolder.disabled = true;
      status.textContent = "";
      actionStatus.textContent = "";
      try {
        if (!await pendingSave && !allowUnsaved) {
          feedback.textContent = "Сначала повторите сохранение текущей заметки.";
          return;
        }
        await action();
      } catch (error) {
        const message = error.name === "QuotaExceededError" ? "Хранилище заполнено." : error.message;
        feedback.textContent = message || "Не удалось выполнить действие.";
      } finally {
        title.readOnly = text.readOnly = noteFolder.disabled = false;
        busy = false;
      }
    }

    function addNotes(additions) {
      return queryNotebook(database, "readwrite", { folders: getAll, notes: (store) => store.count() },
        ({ folders }, stores) => {
          for (const note of additions) {
            if (note.folderId && !folders.some(({ id }) => id === note.folderId)) note.folderId = null;
            stores.notes.add(note);
          }
        });
    }

    try {
      database = await openDatabase();
      loadNotebook(await readNotebook());
      database.onversionchange = () => {
        database.close();
        status.textContent = "Хранилище обновлено. Перезагрузите страницу.";
      };
      controls.disabled = false;
      renderList();
    } catch (error) {
      status.textContent = error.message || "Хранилище браузера недоступно. Откройте приложение по локальному HTTP или HTTPS и проверьте настройки хранения данных.";
      return;
    }

    search.addEventListener("input", renderList);
    folderFilter.addEventListener("change", renderList);

    function editFolder(id) {
      if (busy) return;
      const current = folders.get(id);
      const input = window.prompt(current ? "Новое название папки" : "Название папки", current?.name || "");
      const name = input?.trim();
      if (!name) return;
      perform(async () => {
        if (name.length > 80) throw new Error("Название папки должно содержать до 80 символов.");
        const folder = { id: id || newId(), name };
        await queryNotebook(database, "readwrite", { folders: getAll }, ({ folders }, stores) => {
          if (id && !folders.some((entry) => entry.id === id)) throw new Error("Папка уже удалена.");
          if (folders.some((entry) => entry.id !== id && entry.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru"))) {
            throw new Error("Папка с таким названием уже существует.");
          }
          stores.folders.put(folder);
        });
        loadNotebook(await readNotebook());
        renderFolders();
        folderFilter.value = folder.id;
        renderList();
        folderFilter.focus();
      });
    }

    byId("folder-new").addEventListener("click", () => editFolder(null));
    renameFolder.addEventListener("click", () => editFolder(folderFilter.value));
    deleteFolder.addEventListener("click", () => {
      const id = folderFilter.value;
      const folder = folders.get(id);
      if (busy || !folder || !window.confirm(`Удалить папку «${folder.name}»? Её заметки останутся вне папок.`)) return;
      perform(async () => {
        await queryNotebook(database, "readwrite", { folders: (store) => store.get(id), notes: getAll },
          ({ notes }, stores) => {
            for (const note of notes) {
              if (note.folderId === id) stores.notes.put({ ...note, folderId: null });
            }
            stores.folders.delete(id);
          });
        loadNotebook(await readNotebook());
        renderList();
        folderFilter.focus();
        status.textContent = "Папка удалена. Заметки сохранены.";
      });
    });

    noteFolder.addEventListener("change", () => {
      const id = activeId;
      const folderId = noteFolder.value || null;
      perform(async () => {
        const note = await queryNotebook(database, "readwrite",
          { notes: (store) => store.get(id), folders: (store) => store.get(folderId || "") },
          ({ notes: current, folders: folder }, stores) => {
            if (!current) throw new Error("Заметка уже удалена.");
            if (folderId && !folder) throw new Error("Папка уже удалена.");
            const changed = { ...current, folderId, updatedAt: new Date().toISOString() };
            stores.notes.put(changed);
            return changed;
          });
        notes.set(id, note);
        showMetadata(note);
        actionStatus.textContent = "Папка заметки обновлена.";
      }, { feedback: actionStatus }).finally(renderList);
    });
    list.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-note-id]");
      if (!button || busy) return;
      if (button.dataset.noteId === activeId) {
        byId("note-editor-heading").focus();
        editor.scrollIntoView({ block: "nearest" });
        return;
      }
      perform(async () => {
        const note = await queryNotes(database, "readonly", (store) => store.get(button.dataset.noteId));
        if (!note) {
          notes.delete(button.dataset.noteId);
          renderList();
          throw new Error("Эта заметка уже удалена в другой вкладке.");
        }
        notes.set(note.id, note);
        openNote(note);
      });
    });

    byId("note-new").addEventListener("click", () => perform(async () => {
      const note = { ...newNote(), folderId: folderFilter.value || null };
      await addNotes([note]);
      notes.set(note.id, note);
      search.value = "";
      openNote(note, title);
    }));

    for (const field of [title, text]) field.addEventListener("input", saveDraft);
    retry.addEventListener("click", () => { if (!busy) saveDraft(); });
    window.addEventListener("beforeunload", (event) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    });
    byId("note-back").addEventListener("click", () => search.focus());

    pin.addEventListener("click", () => perform(async () => {
      const note = await updateNote(activeId, (current) => ({ ...current, pinned: !current.pinned }));
      notes.set(note.id, note);
      showMetadata(note);
      renderList();
    }, { feedback: actionStatus }));

    byId("note-delete").addEventListener("click", () => {
      if (busy || !window.confirm(`Удалить заметку «${noteTitle(title.value)}»?`)) return;
      perform(async () => {
        await queryNotes(database, "readwrite", (store) => store.delete(activeId));
        notes.delete(activeId);
        activeId = null;
        pendingSave = Promise.resolve(true);
        dirty = false;
        editor.hidden = true;
        renderList();
        status.textContent = "Заметка удалена.";
        byId("note-new").focus();
      }, { feedback: actionStatus, allowUnsaved: true });
    });

    byId("note-copy").addEventListener("click", async () => {
      if (!text.value) {
        actionStatus.textContent = "В заметке пока нет текста.";
        return;
      }
      try {
        await navigator.clipboard.writeText(text.value);
      } catch {
        text.focus();
        text.select();
        let copied = false;
        try {
          copied = document.execCommand?.("copy");
        } catch {
          // При запрете доступа оставляем текст выделенным для ручного копирования.
        }
        if (!copied) {
          actionStatus.textContent = "Текст выделен. Выберите «Копировать» в меню браузера или клавиатурой.";
          return;
        }
        byId("note-copy").focus();
      }
      actionStatus.textContent = "Текст скопирован.";
    });

    byId("note-print-button").addEventListener("click", () => {
      printPage.querySelector("h1").textContent = noteTitle(title.value);
      printPage.querySelector(".note-print-dates").textContent =
        `Создана ${created.textContent} · Изменена ${updated.textContent}`;
      printPage.querySelector(".note-print-text").textContent = text.value;
      printPage.hidden = false;
      window.print();
    });
    window.addEventListener("afterprint", () => { printPage.hidden = true; });

    byId("notes-import").addEventListener("click", () => { if (!busy) txtFile.click(); });
    byId("notes-restore").addEventListener("click", () => { if (!busy) jsonFile.click(); });
    txtFile.addEventListener("change", () => {
      const files = [...txtFile.files];
      txtFile.value = "";
      if (!files.length) return;
      perform(async () => {
        validateTextBatch(files);
        const imported = await Promise.all(files.map(importText));
        for (const note of imported) note.folderId = folderFilter.value || null;
        await addNotes(imported);
        for (const note of imported) notes.set(note.id, note);
        search.value = "";
        openNote(imported[0]);
        actionStatus.textContent = `Импортировано из TXT: ${imported.length}.`;
      });
    });

    byId("notes-export").addEventListener("click", () => perform(async () => {
      const exported = await readNotebook();
      downloadBackup(exported);
      status.textContent = `Записей в резервной копии: ${exported.notes.length}.`;
    }));

    jsonFile.addEventListener("change", () => {
      const [file] = jsonFile.files;
      jsonFile.value = "";
      if (!file) return;
      perform(async () => {
        if (file.size > maxBackupMiB * 1024 ** 2) {
          throw new Error(`Резервная копия превышает ${maxBackupMiB} МиБ. Выберите файл JSON меньшего размера.`);
        }
        const incoming = parseBackup(await file.text());
        const merged = await queryNotebook(database, "readwrite", { folders: getAll, notes: getAll },
          ({ notes, folders }, stores) => {
            const folderMapping = new Map();
            for (const folder of incoming.folders) {
              const same = folders.find(({ name }) => name.toLocaleLowerCase("ru") === folder.name.toLocaleLowerCase("ru"));
              if (same) {
                folderMapping.set(folder.id, same.id);
                continue;
              }
              const restored = folders.some(({ id }) => id === folder.id) ? { ...folder, id: newId() } : folder;
              stores.folders.add(restored);
              folders.push(restored);
              folderMapping.set(folder.id, restored.id);
            }
            const result = mergeBackup(notes, incoming.notes.map((note) =>
              ({ ...note, folderId: folderMapping.get(note.folderId) ?? null })));
            for (const note of result.additions) stores.notes.add(note);
            return result;
          });
        loadNotebook(await readNotebook());
        search.value = "";
        renderList();
        status.textContent = `Добавлено: ${merged.additions.length}. Совпадений пропущено: ${merged.skipped}. Версий сохранено отдельно: ${merged.conflicts}.`;
      });
    });
  }

  setup();
})();
