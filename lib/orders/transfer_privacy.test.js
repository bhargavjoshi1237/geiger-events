import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("a transferred place carries nothing the old holder said about themselves or their guests", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261224010005_transfer_offers.sql", import.meta.url), "utf8");
  const moved = sql.slice(0, sql.indexOf("-- @down")).match(/update events\.registrations set id = gen_random_uuid\(\)[^;]+;/)[0];
  for (const cleared of ["phone = null", "dietary = null", "accessibility = null", "answers = '{}'::jsonb", "plus_ones = '[]'::jsonb", "- 'listed'"]) {
    assert.ok(moved.includes(cleared), cleared);
  }
  assert.match(sql, /delete from events\.ticket_question_answers where registration_id = any \(v_regs\);/);
});
