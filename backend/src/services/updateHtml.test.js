// node --test src/services/updateHtml.test.js
const test = require("node:test");
const assert = require("node:assert");
const { cleanUpdateHtml } = require("./updateHtml");

test("keeps the editor's formatting", () => {
  const html = '<h3>New</h3><div><b>Bold</b> <font color="#a07828">gold</font></div><ul><li><a href="https://example.com/a?b=1">link</a></li></ul>';
  assert.strictEqual(cleanUpdateHtml(html), html);
});

test("drops everything that could run or restyle the page", () => {
  assert.strictEqual(cleanUpdateHtml("<script>alert(1)</script><img src=x onerror=alert(1)>Hi"), "Hi");
  assert.strictEqual(cleanUpdateHtml('<a href="javascript:alert(1)" onclick="x()">a</a>'), "<a>a</a>");
  assert.strictEqual(cleanUpdateHtml('<div style="position:fixed" class="x">a</div>'), "<div>a</div>");
  assert.strictEqual(cleanUpdateHtml('<font color="red;x">a</font>'), "<font>a</font>");
});
