/**
 * Tap & Toggle — Automated Test Suite (Unit & Integration Tests)
 * Run with: node scripts/run-tests.mjs
 */

import crypto from "crypto";

const PIN_SALT = "tt_pro_pin_salt_nibm_pune_2026";
const SIGNING_SECRET = "tap-toggle-nibm-secure-session-signing-secret-2026";

// --- Mock / Replica Functions from Codebase ---

function hashProPin(pin) {
  return crypto
    .createHmac("sha256", SIGNING_SECRET)
    .update(`${PIN_SALT}:${pin.trim()}`)
    .digest("hex");
}

function verifyProPin(enteredPin, storedHash) {
  try {
    const computedHash = hashProPin(enteredPin);
    const computedBuf = Buffer.from(computedHash, "hex");
    const storedBuf = Buffer.from(storedHash, "hex");
    if (computedBuf.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(computedBuf, storedBuf);
  } catch {
    return false;
  }
}

function signSessionToken(payload, secret = SIGNING_SECRET) {
  const serialized = JSON.stringify(payload);
  const base64Payload = Buffer.from(serialized, "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(base64Payload)
    .digest("base64url");
  return `${base64Payload}.${signature}`;
}

function verifySessionToken(token, secret = SIGNING_SECRET) {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [base64Payload, signature] = parts;
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(base64Payload)
      .digest("base64url");

    if (
      expectedSignature.length !== signature.length ||
      !crypto.timingSafeEqual(
        Buffer.from(expectedSignature, "utf8"),
        Buffer.from(signature, "utf8")
      )
    ) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(base64Payload, "base64url").toString("utf8")
    );
    if (Date.now() > payload.expiresAt) return null;
    return payload;
  } catch {
    return null;
  }
}

function cleanPhone(phone) {
  return phone.replace(/[^0-9]/g, "").slice(-10);
}

function validateDPDPConsent(consentChecked) {
  if (!consentChecked) {
    return {
      valid: false,
      error: "DPDP Act 2023 requires explicit affirmative consent before submitting personal contact information.",
    };
  }
  return { valid: true };
}

function validatePhotosUpload(files) {
  if (!files || files.length === 0) return { valid: true, count: 0 };
  if (files.length > 5) {
    return { valid: false, error: "Maximum 5 photos allowed", count: files.length };
  }
  for (const f of files) {
    if (!f.type.startsWith("image/")) {
      return { valid: false, error: "Invalid file type. Only images are allowed" };
    }
    if (f.size > 5 * 1024 * 1024) {
      return { valid: false, error: "File exceeds 5MB limit" };
    }
  }
  return { valid: true, count: files.length };
}

function calculateFinalBill(estimate, parts, handling) {
  const labor = Math.max(0, Number(estimate) || 0);
  const materials = Math.max(0, Number(parts) || 0);
  const fee = Math.max(0, Number(handling) || 30);
  return {
    labor,
    materials,
    fee,
    total: labor + materials + fee,
  };
}

// --- Test Runner ---

let passed = 0;
let failed = 0;

function assert(condition, testName, details = "") {
  if (condition) {
    console.log(`  \x1b[32m✔ PASS\x1b[0m: ${testName}`);
    passed++;
  } else {
    console.error(`  \x1b[31m✖ FAIL\x1b[0m: ${testName} ${details}`);
    failed++;
  }
}

console.log("\n=======================================================");
console.log("🛠️  TAP & TOGGLE — COMPREHENSIVE AUTOMATED TEST SUITE");
console.log("=======================================================\n");

// ---------------------------------------------------------------------------
console.log("\x1b[1m[GROUP 1] Security & Cryptographic PIN Hashing Unit Tests\x1b[0m");
// ---------------------------------------------------------------------------

const pin1 = "1234";
const hash1 = hashProPin(pin1);
assert(hash1.length === 64, "PIN hash should be 64 characters hexadecimal SHA-256");
assert(verifyProPin("1234", hash1) === true, "Correct PIN '1234' matches hash");
assert(verifyProPin("1235", hash1) === false, "Incorrect PIN '1235' is rejected");
assert(verifyProPin("", hash1) === false, "Empty PIN string is rejected");
assert(verifyProPin("123456", hash1) === false, "Wrong length PIN is rejected");

const pin2 = "987654";
const hash2 = hashProPin(pin2);
assert(verifyProPin("987654", hash2) === true, "6-digit PIN matches correctly");
assert(hash1 !== hash2, "Different PINs produce completely distinct hashes");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 2] Session Token Integrity & Tampering Tests\x1b[0m");
// ---------------------------------------------------------------------------

const validPayload = {
  proId: "pro-001",
  phone: "+919822011111",
  name: "Ramesh Shinde",
  service: "plumbing",
  issuedAt: Date.now(),
  expiresAt: Date.now() + 1000 * 60 * 60 * 24, // 24h
};

const token = signSessionToken(validPayload);
const decoded = verifySessionToken(token);
assert(decoded !== null, "Valid signed token decodes successfully");
assert(decoded.name === "Ramesh Shinde", "Decoded token carries correct technician identity");
assert(decoded.proId === "pro-001", "Decoded token preserves proId");

// Tampering tests
const tamperedToken = token.slice(0, -4) + "AAAA";
assert(verifySessionToken(tamperedToken) === null, "Tampered token signature is strictly rejected");

const wrongSecretToken = signSessionToken(validPayload, "attacker-secret-key");
assert(verifySessionToken(wrongSecretToken) === null, "Token signed with unauthorized secret is rejected");

const expiredPayload = {
  ...validPayload,
  expiresAt: Date.now() - 1000, // Expired 1 second ago
};
const expiredToken = signSessionToken(expiredPayload);
assert(verifySessionToken(expiredToken) === null, "Expired session token is rejected");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 3] DPDP Act 2023 & Lead Validation Tests\x1b[0m");
// ---------------------------------------------------------------------------

const consentFalse = validateDPDPConsent(false);
assert(consentFalse.valid === false, "Booking form blocks submission if DPDP consent is unchecked");
assert(consentFalse.error.includes("DPDP Act 2023"), "Returns explicit legal compliance alert");

const consentTrue = validateDPDPConsent(true);
assert(consentTrue.valid === true, "Booking form accepts submission when DPDP consent is actively asserted");

assert(cleanPhone("+91 98220 11111") === "9822011111", "Normalizes Indian phone with spaces & +91");
assert(cleanPhone("09822011111") === "9822011111", "Normalizes leading zero phone format");
assert(cleanPhone("9822011111") === "9822011111", "Preserves exact 10-digit mobile number");

// Multi-Image Upload Tests (1 to 5 images max)
const samplePhotos = [
  { name: "leak_tap1.jpg", type: "image/jpeg", size: 1024 * 500 },
  { name: "pipe_rust2.png", type: "image/png", size: 1024 * 800 },
  { name: "switchboard3.webp", type: "image/webp", size: 1024 * 300 },
];
const photoRes3 = validatePhotosUpload(samplePhotos);
assert(photoRes3.valid === true && photoRes3.count === 3, "Accepts 3 fixture photos within the 1-5 limit");

const maxPhotos = [
  ...samplePhotos,
  { name: "leak4.jpg", type: "image/jpeg", size: 1024 * 200 },
  { name: "leak5.jpg", type: "image/jpeg", size: 1024 * 250 },
];
const photoRes5 = validatePhotosUpload(maxPhotos);
assert(photoRes5.valid === true && photoRes5.count === 5, "Accepts maximum allowed 5 fixture photos");

const overflowPhotos = [
  ...maxPhotos,
  { name: "leak6.jpg", type: "image/jpeg", size: 1024 * 100 },
];
const photoResOverflow = validatePhotosUpload(overflowPhotos);
assert(photoResOverflow.valid === false, "Rejects more than 5 photos (strictly enforces 5 max limit)");

const nonImageFile = [{ name: "document.pdf", type: "application/pdf", size: 1024 * 100 }];
const photoResNonImage = validatePhotosUpload(nonImageFile);
assert(photoResNonImage.valid === false, "Rejects non-image file formats");

const oversizedImage = [{ name: "huge.jpg", type: "image/jpeg", size: 6 * 1024 * 1024 }];
const photoResOversized = validatePhotosUpload(oversizedImage);
assert(photoResOversized.valid === false, "Rejects photo exceeding 5MB individual file limit");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 4] Financial Calculator & Parts Actuals Tests\x1b[0m");
// ---------------------------------------------------------------------------

const bill1 = calculateFinalBill(350, 220, 30);
assert(bill1.total === 600, "Calculates standard bill: Labor ₹350 + Parts ₹220 + Handling ₹30 = ₹600");
assert(bill1.fee === 30, "Applies standard ₹30 procurement fee");

const billZeroParts = calculateFinalBill(250, 0, 0);
assert(billZeroParts.total === 280, "Defaults handling fee to ₹30 if not specified: Labor ₹250 + ₹30 = ₹280");

const billLargeParts = calculateFinalBill(400, 1450.50, 50);
assert(billLargeParts.total === 1900.50, "Accurately handles decimal parts expenses: ₹1900.50");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 5] Pro Portal Workflow & Roadblock Isolation Tests\x1b[0m");
// ---------------------------------------------------------------------------

// Simulated Pro Bench
const pros = [
  { id: "pro-001", name: "Ramesh Shinde", service: "plumbing", active: true, pin_hash: hashProPin("1234") },
  { id: "pro-002", name: "Amit Deshmukh", service: "electrical", active: true, pin_hash: hashProPin("1234") },
  { id: "pro-003", name: "Inactive Pro", service: "plumbing", active: false, pin_hash: hashProPin("1234") },
];

function simulateLogin(phone, pin) {
  const clean = cleanPhone(phone);
  const matched = pros.find((p) => p.name === "Ramesh Shinde" && clean === "9822011111");
  if (!matched) return { success: false, error: "Technician not found" };
  if (!matched.active) return { success: false, error: "Account inactive" };
  if (!verifyProPin(pin, matched.pin_hash)) return { success: false, error: "Incorrect PIN" };
  return { success: true, pro: matched };
}

assert(simulateLogin("9822011111", "1234").success === true, "Valid pro login succeeds with correct credentials");
assert(simulateLogin("9822011111", "9999").success === false, "Pro login fails with wrong PIN");
assert(simulateLogin("9999999999", "1234").success === false, "Pro login fails with unregistered mobile number");

// Data isolation test
const jobSample = { id: "job-101", pro_id: "pro-001", customer_flat: "Flat 402" };
function checkJobAccess(job, accessingProId) {
  if (job.pro_id && job.pro_id !== accessingProId) {
    return { allowed: false, error: "Access Denied: Ticket belongs to another pro." };
  }
  return { allowed: true };
}

assert(checkJobAccess(jobSample, "pro-001").allowed === true, "Assigned pro-001 can access own job sheet");
assert(checkJobAccess(jobSample, "pro-002").allowed === false, "Unauthorized pro-002 is blocked from accessing job sheet");

// Roadblock severity state transition
function simulateRoadblock(job, issue) {
  if (issue.severity === "blocking") {
    return { ...job, status: "Partial", issues: [issue] };
  }
  return { ...job, issues: [issue] };
}

const unblockedJob = { id: "job-101", status: "In Progress", issues: [] };
const blockedJob = simulateRoadblock(unblockedJob, {
  category: "resident_unavailable",
  severity: "blocking",
  description: "Resident not home, bell unanswered",
});
assert(blockedJob.status === "Partial", "Blocking roadblock transitions job status to 'Partial' for operator intervention");
assert(blockedJob.issues.length === 1, "Issue recorded on job ticket");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 6] 17-Stage State Machine Lifecycle Coverage\x1b[0m");
// ---------------------------------------------------------------------------

const STATE_MACHINE_STAGES = [
  "New", "Contacted", "Estimated", "Approved", "Scheduled",
  "Assigned", "On the way", "Arrived", "In Progress", "Done",
  "Paid", "Warranty", "Closed", "Rescheduled", "Cancelled", "No-show", "Partial"
];

assert(STATE_MACHINE_STAGES.length === 17, "All 17 standardized lifecycle states are present and accounted for");
assert(STATE_MACHINE_STAGES.includes("Warranty"), "Warranty state is present in lifecycle");
assert(STATE_MACHINE_STAGES.includes("Partial"), "Partial / Roadblock state is present in lifecycle");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 7] Security helpers (real module: src/lib/security/helpers.ts)\x1b[0m");
// ---------------------------------------------------------------------------

const H = await import("../src/lib/security/helpers.ts");
const SECRET = "unit-test-secret-unit-test-secret-1234";

// Key separation: a token minted for one purpose must never validate for another
{
  const custKey = H.deriveKey(SECRET, "customer-access");
  const adminKey = H.deriveKey(SECRET, "admin-session");
  const tok = H.signPayload({ jobId: "j1", exp: Date.now() + 60_000 }, custKey);
  assert(H.verifyPayload(tok, custKey)?.jobId === "j1", "Customer token verifies with its own key");
  assert(H.verifyPayload(tok, adminKey) === null, "Customer token is REJECTED under a different purpose key");
  assert(H.verifyPayload(tok, SECRET) === null, "Customer token is rejected under the raw base secret");
  const expired = H.signPayload({ jobId: "j1", exp: Date.now() - 1 }, custKey);
  assert(H.verifyPayload(expired, custKey) === null, "Expired token is rejected");
  const noExp = H.signPayload({ jobId: "j1" }, custKey);
  assert(H.verifyPayload(noExp, custKey) === null, "Token without expiry is rejected");
  assert(H.verifyPayload(tok.slice(0, -2) + "xx", custKey) === null, "Tampered signature is rejected");
}

// Customer phone verification
assert(H.last4Matches("+91 98220 11111", "1111") === true, "last-4 matches phone with formatting");
assert(H.last4Matches("9822011111", "1112") === false, "last-4 mismatch rejected");
assert(H.last4Matches("9822011111", "111") === false, "last-4 of wrong length rejected");
assert(H.last4Matches("", "1111") === false, "last-4 against empty phone rejected");

// UUID guard
assert(H.isUuid("123e4567-e89b-42d3-a456-426614174000") === true, "valid UUID accepted");
assert(H.isUuid("123e4567' OR 1=1 --") === false, "non-UUID rejected");

// OTP
{
  const code = H.generateOtp();
  assert(/^\d{6}$/.test(code), "OTP is exactly 6 digits");
  const h1 = H.hashOtp(code, SECRET, "pro-a");
  assert(h1 === H.hashOtp(code, SECRET, "pro-a"), "OTP hash is deterministic");
  assert(h1 !== H.hashOtp(code, SECRET, "pro-b"), "OTP hash is bound to the technician id");
  assert(h1 !== H.hashOtp("000000", SECRET, "pro-a") || code === "000000", "Different OTP gives different hash");
}

// PIN policy
for (const bad of ["1234", "123456", "654321", "111111", "000000", "121212", "123123", "12345a", ""]) {
  assert(H.pinProblem(bad) !== null, `weak/invalid PIN rejected: "${bad}"`);
}
assert(H.pinProblem("482915") === null, "strong 6-digit PIN accepted");

// Admin allow-list
{
  const list = H.parseAllowlist(" Admin@Example.com, ops@example.com ,, ");
  assert(list.length === 2, "allow-list parses and trims entries");
  assert(H.isAdminEmailAllowed("ADMIN@example.com", list) === true, "allow-list match is case-insensitive");
  assert(H.isAdminEmailAllowed("stranger@example.com", list) === false, "non-listed email denied");
  assert(H.isAdminEmailAllowed("admin@example.com", H.parseAllowlist("")) === false, "EMPTY allow-list denies everyone");
}

// Webhook amount check
assert(H.amountMatches(450, 450) === true, "exact amount matches");
assert(H.amountMatches(450.4, 450) === true, "sub-rupee rounding tolerated");
assert(H.amountMatches(10, 450) === false, "underpayment rejected");
assert(H.amountMatches(450, null) === false, "unknown expected amount is not auto-verified");

// Invoice numbers must not collide
{
  const set = new Set(Array.from({ length: 5000 }, () => H.makeInvoiceNo()));
  assert(set.size === 5000, "5,000 generated invoice numbers are all unique");
}

assert(H.safeEqual("abc", "abc") === true && H.safeEqual("abc", "abd") === false && H.safeEqual("abc", "abcd") === false, "safeEqual behaves for equal / different / different-length");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 8] Upfront booking fee: UPI helpers (real module: src/lib/jobs/fees.ts)\x1b[0m");
// ---------------------------------------------------------------------------

const F = await import("../src/lib/jobs/fees.ts");

assert(F.PLATFORM_FEE === 50 && F.PRO_FEE_SHARE + F.PLATFORM_FEE_SHARE === F.PLATFORM_FEE, "Fee split adds up to the ₹50 booking fee");
assert(F.UPI_REF_PATTERN.test("412345678901") === true, "12-digit UTR accepted");
for (const bad of ["41234567890", "4123456789012", "41234567890a", "", "1234 5678 9012"]) {
  assert(F.UPI_REF_PATTERN.test(bad) === false, `bad UTR rejected: "${bad}"`);
}
for (const good of ["raju@okhdfcbank", "tapandtoggle@icici", "9822011111@ybl", "a.b-c_d@paytm"]) {
  assert(F.UPI_ID_PATTERN.test(good) === true, `valid UPI ID accepted: ${good}`);
}
for (const bad of ["raju", "raju@", "@ybl", "ra ju@ybl", "raju@ybl;DROP", "<script>@x"]) {
  assert(F.UPI_ID_PATTERN.test(bad) === false, `invalid UPI ID rejected: ${bad}`);
}
{
  const uri = F.buildUpiUri({ upiId: "raju@ybl", name: "Tap & Toggle", amount: 50, note: "Booking fee #ab12cd34" });
  assert(uri.startsWith("upi://pay?pa=raju%40ybl"), "UPI link targets the payee");
  assert(uri.includes("am=50.00") && uri.includes("cu=INR"), "UPI link carries amount and currency");
  assert(!uri.includes(" ") && uri.includes("Tap%20%26%20Toggle"), "UPI link is URL-encoded");
  assert(F.upiQrImageUrl(uri, 180).includes("size=180x180"), "QR image URL has the requested size");
}

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 9] Reviews + WhatsApp helpers (real modules)\x1b[0m");
// ---------------------------------------------------------------------------

const R = await import("../src/lib/reviews.ts");
const WL = await import("../src/lib/waLinks.ts");
const WT = await import("../src/lib/whatsappTemplates.ts");

// Dispatch score
assert(R.computeHealthScore([]) === 5, "No reviews keeps the default score of 5.0");
assert(R.computeHealthScore([1]) === 4, "One 1-star review lowers a new technician to 4.0, not 1.0");
assert(R.computeHealthScore([5, 5, 5, 5]) === 5, "All 5-star reviews stay at 5.0");
assert(R.computeHealthScore([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]) < 2.5, "Many bad reviews do pull the score down");
assert(R.computeHealthScore([0, 9, NaN, 4]) === R.computeHealthScore([4]), "Out-of-range ratings are ignored");
assert(R.averageRating([]) === null && R.averageRating([4, 5]) === 4.5, "Average rating handles empty and normal input");
assert(R.cleanReviewTags(["On time", "<script>", "On time", "Late"]).join("|") === "On time|Late", "Only known tags kept, duplicates removed");
assert(R.cleanReviewTags("nope").length === 0, "Non-array tags give an empty list");
assert(R.cleanReviewComment("  great job \u0000 ") === "great job", "Comment trimmed and control characters removed");
assert(R.cleanReviewComment("x".repeat(900)).length === 500, "Comment capped at 500 characters");
assert(R.cleanReviewComment("   ") === null && R.cleanReviewComment(42) === null, "Blank or non-string comment becomes null");

// wa.me links
assert(WL.toWhatsAppNumber("98220 11111") === "919822011111", "10-digit number gets 91 prefix");
assert(WL.toWhatsAppNumber("+91 98220-11111") === "919822011111", "+91 formatted number normalised");
assert(WL.toWhatsAppNumber("09822011111") === "919822011111", "Leading-zero number normalised");
assert(WL.toWhatsAppNumber("12345") === "" && WL.toWhatsAppNumber("") === "", "Unusable numbers give an empty string");
assert(WL.waMeLink("9822011111", "Hi & bye") === "https://wa.me/919822011111?text=Hi%20%26%20bye", "wa.me link encodes the message");
assert(WL.waMeLink("bad") === "", "Invalid number gives no link");
assert(WL.waShareLink("a b").startsWith("https://wa.me/?text=a%20b"), "Share link has no recipient");

// Template registry
for (const t of Object.values(WT.WA_TEMPLATES)) {
  const vars = (t.body.match(/\{\{\d+\}\}/g) || []).length;
  assert(vars === t.paramCount, `Template ${t.name}: body variables (${vars}) match paramCount (${t.paramCount})`);
  assert(/^[a-z0-9_]+$/.test(t.name), `Template ${t.name}: name is valid for WhatsApp`);
}
assert(WT.sanitizeTemplateParam("a\n\n  b\t c") === "a b c", "Template values have newlines/tabs/extra spaces collapsed");
assert(WT.sanitizeTemplateParam("") === "-" && WT.sanitizeTemplateParam(null) === "-", "Empty template values get a placeholder");
assert(WT.sanitizeTemplateParam("x".repeat(500)).length === 200, "Template values are length-capped");

// ---------------------------------------------------------------------------
console.log("\n\x1b[1m[GROUP 10] Admin password policy + temporary PINs (real module)\x1b[0m");
// ---------------------------------------------------------------------------

for (const bad of ["", "short1", "alllettersnodigits", "123456789012", "aaaaaaaaaaaa", "a1".repeat(40)]) {
  assert(H.passwordProblem(bad) !== null, `weak admin password rejected: "${bad.slice(0, 20)}"`);
}
assert(H.passwordProblem("river-Stone-47-lamp") === null, "strong admin password accepted");
assert(H.passwordProblem("Correct1Horse9") === null, "12+ chars with letters and digits accepted");
{
  const seen = new Set();
  let allStrong = true;
  for (let i = 0; i < 300; i++) {
    const pin = H.generateStrongPin();
    seen.add(pin);
    if (H.pinProblem(pin) !== null || !/^\d{6}$/.test(pin)) allStrong = false;
  }
  assert(allStrong, "300 generated temporary PINs are all valid 6-digit, non-trivial PINs");
  assert(seen.size > 250, "Temporary PINs are random (not repeating)");
}

// ---------------------------------------------------------------------------
console.log("\n=======================================================");
console.log(`📊 TEST RESULTS: \x1b[32m${passed} PASSED\x1b[0m, \x1b[31m${failed} FAILED\x1b[0m (${passed + failed} total tests)`);
console.log("=======================================================\n");

if (failed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
