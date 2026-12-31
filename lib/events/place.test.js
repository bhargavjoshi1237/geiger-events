import assert from "node:assert/strict";
import test from "node:test";

import { samePlace, shortPlace } from "./place.js";

const LONG = "Barre Opera House, 6, North Main Street, Barre Downtown Historic District, Barre, Washington County, Vermont, 05641, United States";

test("a looked-up address is cut to street, town and state, without the venue again", () => {
  assert.equal(shortPlace(LONG, "Barre Opera House"), "6 North Main Street, Barre, Vermont");
  assert.equal(shortPlace("61, Southwark Street, Bankside, London Borough of Southwark, London, Greater London, England, SE1 0HL, United Kingdom", "The Glasshouse"), "61 Southwark Street, London, England");
});

test("an address someone typed stays as they typed it", () => {
  for (const address of ["6 North Main Street, Barre, VT 05641", "Frogmore Street, Bristol BS1 5NA", "Hall 2, 5 High Street, Leeds, UK", "Barre Opera House", ""]) assert.equal(shortPlace(address, "Town Hall"), address);
  assert.equal(shortPlace("Barre Opera House", "Barre Opera House"), "Barre Opera House");
});

test("the same address in other words is the same place", () => {
  assert.equal(samePlace(LONG, "6 North Main Street, Barre, VT 05641"), true);
  assert.equal(samePlace(LONG, "6 North Main Street, Barre, Vermont"), true);
  for (const other of ["8 North Main Street, Barre, VT 05641", "6 North Main Street, Concord, VT", "6 North Main Street, Rye", "125 E 11th St, New York", "Barre, Vermont", "6 High Street, Leeds", ""]) assert.equal(samePlace(LONG, other), false, other);
});
