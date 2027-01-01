"use strict";

const parishCalendar = (() => {
  const year = 2027;
  const timeZone = "Europe/Moscow";
  const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dateLabel = new Intl.DateTimeFormat("ru", {
    timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric"
  });
  const monthLabel = new Intl.DateTimeFormat("ru", { timeZone, month: "long" });
  const byId = (id) => document.getElementById(id);
  const label = (formatter, key) => formatter.format(new Date(`${key}T12:00:00Z`));
  const today = (now = new Date()) => {
    const parts = dateKey.formatToParts(now);
    return ["year", "month", "day"].map((unit) => parts.find(({ type }) => type === unit).value).join("-");
  };
  const displayName = (value) => value[0].toLocaleUpperCase("ru") + value.slice(1);

  const banner = byId("today-date");
  const summary = byId("today-event");
  const month = byId("calendar-month");
  const todayButton = byId("calendar-today");
  const list = byId("calendar-days");
  const status = byId("calendar-status");
  const reportDate = byId("photo-date");
  const reportHint = byId("photo-calendar-hint");
  let calendar;
  let todayKey;
  let monthNumber;
  let loadError = false;

  function addGroup(parent, title, events) {
    if (!events?.length) return;
    const term = document.createElement("dt");
    term.textContent = title;
    parent.append(term);
    for (const event of events) {
      const row = document.createElement("dd");
      row.textContent = event;
      parent.append(row);
    }
  }

  function renderMonth(focusToday = false) {
    if (!calendar) return;
    const prefix = `${year}-${month.value}-`;
    const fragment = document.createDocumentFragment();
    let currentButton;
    for (const [key, entry] of Object.entries(calendar.days)) {
      if (!key.startsWith(prefix)) continue;
      const item = document.createElement("li");
      const details = document.createElement("details");
      const heading = document.createElement("summary");
      const date = document.createElement("time");
      date.dateTime = key;
      date.textContent = displayName(label(dateLabel, key));
      const title = document.createElement("strong");
      title.textContent = entry.title;
      heading.append(date, title);
      if (key === todayKey) {
        heading.setAttribute("aria-current", "date");
        currentButton = heading;
      }
      const events = document.createElement("dl");
      addGroup(events, "Праздники", entry.feasts);
      addGroup(events, "Память святых и святынь", entry.saints);
      addGroup(events, "Поминовение усопших", entry.memorials);
      addGroup(events, "Церковный круг", entry.observances);
      addGroup(events, "Пост", [entry.fast.name, entry.fast.rule].filter(Boolean));
      for (const region of calendar.regions) {
        addGroup(events, region.title, region.days[key]?.events);
      }
      const sources = document.createElement("p");
      sources.className = "calendar-sources hint";
      for (const id of ["rop", "pravoslavie"]) {
        if (!entry.sources[id]) continue;
        const link = document.createElement("a");
        link.href = entry.sources[id];
        link.textContent = calendar.sources[id].title;
        sources.append(link);
      }
      for (const region of calendar.regions) {
        const url = region.days[key]?.source;
        if (!url) continue;
        const link = document.createElement("a");
        link.href = url;
        link.textContent = region.title;
        sources.append(link);
      }
      details.append(heading, events, sources);
      item.append(details);
      fragment.append(item);
    }
    list.replaceChildren(fragment);
    monthNumber = month.value;
    if (focusToday && currentButton) {
      currentButton.parentElement.open = true;
      currentButton.focus();
      currentButton.scrollIntoView({ block: "nearest" });
    }
  }

  function updateReportHint() {
    const entry = calendar?.days[reportDate.value];
    reportHint.hidden = !entry;
    reportHint.textContent = entry ? `В календаре на эту дату — ${entry.title}` : "";
  }

  function updateToday() {
    const key = today();
    const changed = key !== todayKey;
    todayKey = key;
    banner.dateTime = key;
    banner.textContent = displayName(label(dateLabel, key));
    const inYear = key.startsWith(`${year}-`);
    summary.textContent = calendar?.days[key]?.title || (inYear
      ? (loadError ? "Календарные данные недоступны" : "Загружаем календарь…")
      : `Открыть календарь на ${year} год`);
    todayButton.hidden = !calendar || !inYear;
    if (changed && calendar) renderMonth();
  }

  for (let index = 1; index <= 12; index++) {
    const value = String(index).padStart(2, "0");
    month.add(new Option(displayName(label(monthLabel, `${year}-${value}-01`)), value));
  }
  month.addEventListener("change", () => renderMonth());
  todayButton.addEventListener("click", () => {
    month.value = todayKey.slice(5, 7);
    renderMonth(true);
  });
  document.querySelector(".calendar-banner").addEventListener("click", () => {
    if (!calendar?.days[todayKey] || monthNumber === todayKey.slice(5, 7)) return;
    month.value = todayKey.slice(5, 7);
    renderMonth();
  });
  reportDate.addEventListener("input", updateReportHint);
  reportDate.addEventListener("parish-date-update", updateReportHint);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) updateToday(); });
  window.setInterval(updateToday, 30_000);
  updateToday();

  fetch("./data/calendar-2027.json").then((response) => {
    if (!response.ok) throw new Error("Календарь недоступен.");
    return response.json();
  }).then((data) => {
    if (data.schema !== 1 || data.year !== year || data.timeZone !== timeZone
      || Object.keys(data.days).length !== 365) throw new Error("Неполный календарь.");
    calendar = data;
    month.value = todayKey.startsWith(`${year}-`) ? todayKey.slice(5, 7) : "01";
    month.disabled = false;
    updateToday();
    renderMonth();
    updateReportHint();
    const verified = Object.values(data.days).filter(({ sources }) => sources.rop).length;
    if (verified < 365) {
      status.textContent = `На сайтах обоих источников подтверждено дней: ${verified}. Для остальных дней использован календарь Православие.Ru.`;
    }
  }).catch((error) => {
    calendar = null;
    loadError = true;
    updateToday();
    status.textContent = "Не удалось открыть календарь. Откройте приложение по HTTP или HTTPS и обновите страницу.";
    console.warn(error);
  });

  return { today };
})();
