import test from "node:test";
import assert from "node:assert/strict";
import { isTestUpi, upiLink } from "../../src/lib/upi.ts";

test("UPI link carries payee, exact amount and note", () => {
  assert.equal(upiLink({ upiId: "ravi@okbank", name: "Ravi Patil", amount: 50, note: "TT-2612-0004 visit" }),
    "upi://pay?pa=ravi@okbank&pn=Ravi%20Patil&am=50.00&cu=INR&tn=TT-2612-0004%20visit");
});

test("a payee can't add or change fields in the link", () => {
  const u = new URL(upiLink({ upiId: "a&am=1@x", name: "A&am=1#", amount: 499.5, note: "x&pa=evil@x" }));
  assert.deepEqual(u.searchParams.getAll("am"), ["499.50"]);
  assert.deepEqual(u.searchParams.getAll("pa"), ["a&am=1@x"]);
});

test("Razorpay's dummy IDs are recognised, real ones aren't", () => {
  for (const id of ["success@razorpay", " Failure@Razorpay "]) assert.equal(isTestUpi(id), true);
  for (const id of ["ravi@okaxis", "razorpay@okaxis", "", null, undefined]) assert.equal(isTestUpi(id), false);
});
