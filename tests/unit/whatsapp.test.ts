import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatchWhatsAppNumber, toWhatsAppNumber, waMeLink, waShareLink } from "../../src/lib/waLinks.ts";

test("normalises Indian mobile numbers for WhatsApp", () => {
  assert.equal(toWhatsAppNumber("9876543210"), "919876543210");
  assert.equal(toWhatsAppNumber("+91 98765 43210"), "919876543210");
  assert.equal(toWhatsAppNumber("09876543210"), "919876543210");
  assert.equal(toWhatsAppNumber("12345"), "");
  assert.equal(toWhatsAppNumber(null), "");
});

test("builds click-to-chat and share links, never with a fallback number", () => {
  assert.equal(waMeLink(""), "");
  assert.equal(waMeLink("9876543210"), "https://wa.me/919876543210");
  assert.equal(
    waMeLink("9876543210", "Need help?"),
    "https://wa.me/919876543210?text=Need%20help%3F",
  );
  assert.equal(waShareLink("Hi"), "https://wa.me/?text=Hi");
});

test("reads only the configured business number", () => {
  const key = "NEXT_PUBLIC_DISPATCH_WHATSAPP";
  const previous = process.env[key];
  delete process.env[key];
  assert.equal(dispatchWhatsAppNumber(), "");
  assert.equal(waMeLink(dispatchWhatsAppNumber()), "");
  process.env[key] = "9876543210";
  assert.equal(dispatchWhatsAppNumber(), "9876543210");
  assert.equal(waMeLink(dispatchWhatsAppNumber()), "https://wa.me/919876543210");
  if (previous === undefined) delete process.env[key];
  else process.env[key] = previous;
});
