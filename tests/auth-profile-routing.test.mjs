import assert from "node:assert/strict";
import test from "node:test";
import { shouldOfferProfileSetup } from "../app/auth/profile-setup.ts";

const created_at = "2026-12-05T10:00:00.000Z";

test("only a new account sees the optional profile prompt once", () => {
  assert.equal(shouldOfferProfileSetup({ created_at, last_sign_in_at: "2026-12-05T10:02:00.000Z", user_metadata: {} }), true);
  assert.equal(shouldOfferProfileSetup({ created_at, last_sign_in_at: "2026-12-05T10:03:00.000Z", user_metadata: { profile_setup_prompted: true } }), false);
  assert.equal(shouldOfferProfileSetup({ created_at, last_sign_in_at: "2026-12-05T10:04:00.000Z", user_metadata: { profile_setup_completed: true } }), false);
});

test("existing accounts without profile metadata go to their requested page", () => {
  assert.equal(shouldOfferProfileSetup({ created_at, last_sign_in_at: "2026-12-06T10:00:00.000Z", user_metadata: {} }), false);
  assert.equal(shouldOfferProfileSetup({ created_at, user_metadata: {} }), false);
});
