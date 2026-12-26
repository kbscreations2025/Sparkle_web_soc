const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildImageAnimationPrompt, SCRIPT_CAMERA, SCRIPT_MAX, CAMERA_STYLES, MOOD_STYLES } = require("./video");

const script = "Start close on the centre stone. Pull back to the whole ring on white marble. Hold still.";
const presets = [...CAMERA_STYLES, ...MOOD_STYLES].map((style) => style.value);

test("a script replaces the camera and mood, and closes the prompt", () => {
  for (const maxLength of [null, 900]) {
    const prompt = buildImageAnimationPrompt({ camera: SCRIPT_CAMERA, mood: "golden", description: script, designSpec: "a gold ring, 12 stones", maxLength });
    assert.ok(prompt.endsWith(script));
    assert.ok(presets.every((value) => !prompt.includes(value)));
  }
});

test("the longest script reaches a model with a prompt limit whole", () => {
  const description = "a".repeat(SCRIPT_MAX);
  const prompt = buildImageAnimationPrompt({ camera: SCRIPT_CAMERA, description, viewCount: 3, designSpec: "gold, ".repeat(300), maxLength: 2500 });
  assert.ok(prompt.length <= 2500);
  assert.ok(prompt.endsWith(description));
});

test("the camera choices keep their own direction", () => {
  const prompt = buildImageAnimationPrompt({ camera: "pan", mood: "golden", description: "slower" });
  assert.ok(prompt.includes(CAMERA_STYLES.find((style) => style.id === "pan").value));
  assert.ok(prompt.endsWith("Additional direction: slower."));
});
