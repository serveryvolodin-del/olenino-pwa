"use strict";

const pngFilename = (() => {
  const dateTime = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  });
  const russian = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z",
    и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
    с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch",
    ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya"
  };
  // The synchronous click handler needs a unique name even across tabs and page reloads.
  const instance = Array.from(crypto.getRandomValues(new Uint32Array(2)), (value) =>
    value.toString(36).padStart(7, "0")).join("");
  let sequence = 0;

  function eventSlug(value) {
    const transliterated = value.normalize("NFC").replace(/[А-Яа-яЁё]/gu, (letter) => {
      const lower = letter.toLowerCase();
      const latin = russian[lower];
      return letter === lower ? latin : latin.charAt(0).toUpperCase() + latin.slice(1);
    });
    const slug = transliterated.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/gu, "");
    return Array.from(slug).slice(0, 44).join("").replace(/-$/u, "");
  }

  return (type, event = "", now = new Date()) => {
    const parts = Object.fromEntries(dateTime.formatToParts(now).map(({ type, value }) => [type, value]));
    const date = `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
    const milliseconds = String(now.getUTCMilliseconds()).padStart(3, "0");
    const time = `${parts.hour}${parts.minute}${parts.second}${milliseconds}-${instance}${(++sequence).toString(36)}`;
    return ["Olenino", type, eventSlug(event), date, time].filter(Boolean).join("_") + ".png";
  };
})();
