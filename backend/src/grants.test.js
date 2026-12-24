// node --test src/grants.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { GRANT_GROUPS, DEFAULT_MEMBER_GRANTS, unknownGrants } = require("./grants");

const offered = GRANT_GROUPS.flatMap((group) => group.grants).filter(({ hidden }) => !hidden).map(({ grant }) => grant);

test("every tool in the menu can be given to someone", () => {
  const nav = fs.readFileSync(path.join(__dirname, "../../frontend/lib/nav.ts"), "utf8");
  const needed = [...nav.matchAll(/^    permission: "(tool\.\w+\.run)"/gm)].map(([, grant]) => grant);
  assert.ok(needed.length > 9 && needed.includes("tool.cad_to_render.run"));
  for (const grant of needed) assert.ok(offered.includes(grant), grant);
});

test("a new member isn't given the costly tool, the unfinished one or the one whose page is gone", () => {
  for (const key of ["image_to_video", "cad_to_render", "product_background"]) {
    assert.ok(!DEFAULT_MEMBER_GRANTS.includes(`tool.${key}.run`), key);
    assert.equal(unknownGrants([`tool.${key}.run`]).length, 0, key);
  }
  assert.ok(DEFAULT_MEMBER_GRANTS.includes("tool.chat_to_edit.run"));
  assert.ok(!offered.includes("tool.product_background.run"));
});
