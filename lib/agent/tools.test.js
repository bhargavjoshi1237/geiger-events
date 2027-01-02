import test from "node:test";
import assert from "node:assert/strict";

import { SCREENS, findScreen } from "../ai_builder/sections.js";
import { GROUPS } from "./groups.js";
import { INSTRUCTIONS } from "./instructions.js";
import { PAGE_TOOLS, SERVER_TOOLS, TOOLS, VERSION } from "./tools.js";

test("every tool is described and closed to unknown fields", () => {
  assert.deepEqual(SERVER_TOOLS.map((tool) => tool.name), ["read_event", "list_events", "find_settings", "read_settings", "read_link", "read_colours", "update_basics", "update_list", "update_settings", "update_design", "save_version", "update_phone", "update_blocks", "place_picture", "translate_page"]);
  assert.deepEqual(PAGE_TOOLS.map((tool) => tool.name), ["ask_options", "open_screen", "show_section", "look_at_page", "take_pictures", "offer_version", "offer_publish"]);
  for (const tool of TOOLS) {
    assert.deepEqual(Object.keys(tool), ["name", "description", "input_schema"]);
    assert.equal(tool.input_schema.additionalProperties, false);
    for (const [key, property] of Object.entries(tool.input_schema.properties)) assert.ok(property.type && property.description, `${tool.name}.${key}`);
  }
  assert.ok(JSON.stringify(TOOLS).length < 32_500);
  assert.match(VERSION, /^[0-9a-f]{12}$/);
});

test("the assistant has no way to publish, or change who sees the event", () => {
  const all = JSON.stringify(SERVER_TOOLS.map((tool) => tool.input_schema));
  assert.doesNotMatch(all, /"(status|visibility|isListable)"/);
  assert.ok(!GROUPS.some((group) => ["access", "accessCodes", "url"].includes(group.key)));
});

test("sections come from the editor's own list", () => {
  const sections = (name) => PAGE_TOOLS.find((tool) => tool.name === name).input_schema.properties.section.enum;
  assert.deepEqual(sections("open_screen"), SCREENS.map((screen) => screen.key));
  assert.ok(sections("show_section").every((key) => findScreen(key).part));
  for (const group of GROUPS) assert.ok(findScreen(group.section), `${group.id}: ${group.section}`);
});

test("the instructions are the same for everyone and follow their own rules", () => {
  assert.doesNotMatch(INSTRUCTIONS, /\b20\d\d\b|\$\{|—|–/);
  assert.doesNotMatch(JSON.stringify(TOOLS), /—|–/);
  for (const [name] of INSTRUCTIONS.matchAll(/\b[a-z]+_[a-z]+\b/g)) assert.ok(TOOLS.some((tool) => tool.name === name), name);
});
