/** Something a person typed, trimmed and cut to `max` characters; "" for anything that isn't text. */
const clean = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** The same, on one line. */
const oneLine = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

module.exports = { clean, oneLine };
