const sanitizeHtml = require("sanitize-html");

/**
 * The formatting a super admin's update may carry, and nothing else. Mirrors
 * frontend/lib/richText.ts, which writes and shows it: change them together.
 */
const cleanUpdateHtml = (html) =>
  sanitizeHtml(html, {
    allowedTags: ["b", "i", "u", "s", "h3", "ul", "ol", "li", "a", "font", "div", "br"],
    allowedAttributes: { a: ["href"], font: ["color"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    transformTags: {
      font: (tagName, { color }) => ({ tagName, attribs: /^#[0-9a-f]{6}$/i.test(color ?? "") ? { color } : {} }),
    },
  });

module.exports = { cleanUpdateHtml };
