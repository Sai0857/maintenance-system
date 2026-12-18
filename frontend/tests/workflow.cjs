// Run through backend/tests/run_browser.py against a fresh local development database.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const url = process.argv[2];
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const click = (page, name) => button(page, name).click();
const errors = [];

async function checkWidth(page, screen) {
  const overflow = await page.evaluate(() => {
    const containers = document.querySelectorAll("html, main, header, [role=dialog], nav");
    return Array.from(containers).filter(el => el.scrollWidth > el.clientWidth + 1)
      .map(el => [el.tagName, el.scrollWidth, el.clientWidth]);
  });
  assert.deepEqual(overflow, [], screen + " should fit on screen");
}

async function login(browser, id, width) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", res => {
    if (res.status() >= 400 && !["/api/notifications/read-all", "/api/auth/me"].includes(new URL(res.url()).pathname)) {
      errors.push(res.status() + " " + res.url());
    }
  });
  await page.goto(url);
  await page.getByLabel("Employee ID").fill(id);
  await page.locator("#login-password").fill("Pass@123");
  await click(page, "Sign in");
  await page.getByText(id, { exact: true }).last().waitFor({ state: "attached" });
  if (id === "HEAD-4001") await page.getByText("Volume & Resolution by Category").waitFor();
  else await page.getByText(/^Showing \d+ of \d+ complaints/).waitFor();
  await checkWidth(page, id);
  return page;
}

async function submitAction(page, label, endpoint) {
  const response = page.waitForResponse(res =>
    res.request().method() === "POST" && res.url().endsWith(endpoint));
  await click(page, label);
  const res = await response;
  assert.ok(res.ok(), label + " " + res.status());
  return res.json();
}

async function run(browser) {
  const emp = await login(browser, "EMP-1001", 360);
  await emp.getByText("ECM-2026-0001").waitFor();
  await emp.getByLabel("Search complaints").fill("no-such-match");
  await emp.getByLabel("Overdue Only").check();
  await emp.getByLabel("Filter by priority").selectOption("critical");
  await click(emp, /Total Submitted 5/);
  await emp.getByText("Showing 5 of 5 complaints").waitFor();
  await emp.getByText("ECM-2026-0001").click();
  const comment = emp.getByPlaceholder("Add a comment or update...");
  await comment.fill("Private draft");
  await click(emp, "Close complaint details");
  await emp.getByText("ECM-2026-0002").click();
  assert.equal(await comment.inputValue(), "");
  await checkWidth(emp, "mobile details");
  await emp.keyboard.press("Escape");
  await click(emp, "More");
  await click(emp, "QR Assets");
  await emp.getByText("AST-PRN-03").waitFor();
  assert.equal(await emp.getByRole("searchbox").count(), 0);
  // Feed the app's own label through a browser camera stream to exercise the decoder.
  const label = emp.locator('img[alt$="AST-PRN-03"]');
  await label.waitFor();
  await label.evaluate(async image => {
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = image.naturalWidth;
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(10);
      const timer = setInterval(() => {
        if (!stream.active) clearInterval(timer);
        else canvas.getContext("2d").drawImage(image, 0, 0);
      }, 100);
      return stream;
    };
  });
  await click(emp, "Report");
  await checkWidth(emp, "mobile report");
  assert.equal(await emp.locator("fieldset button[aria-pressed]").count(), 9);
  assert.ok(await emp.getByLabel("Use my registered contact details").isChecked());
  assert.ok(await emp.locator("input[type=tel]").inputValue());
  await click(emp, "Scan Asset QR Code");
  await emp.getByText(/Asset linked/).waitFor();
  assert.equal(await button(emp, "Laser Printer").getAttribute("aria-pressed"), "true");
  const title = "QA duplex printer display failure";
  await emp.locator("#issue-title").fill(title);
  await click(emp, "Go back");
  await click(emp, "Keep editing");
  const ticket = await submitAction(emp, "Submit Complaint", "/api/complaints");
  assert.equal(ticket.status, "submitted");
  assert.equal(ticket.description, "");
  await emp.getByText("Complaint Registered Successfully").waitFor();
  await click(emp, "Report Another Issue");
  assert.equal(await emp.locator("#issue-title").inputValue(), "");
  assert.equal(await emp.getByLabel("Room / area").inputValue(), "");
  const picker = emp.locator("form input[type=file]");
  const png = await emp.screenshot();
  await picker.setInputFiles(Array.from({length: 6}, (_, i) => ({
    name: "photo" + i + ".png", mimeType: "image/png", buffer: png
  })));
  await emp.getByText(/Some files were skipped/).waitFor();
  assert.equal(await emp.getByAltText("Preview").count(), 5);
  await click(emp, "Remove photo0.png");
  assert.equal(await emp.getByAltText("Preview").count(), 4);
  console.log("PASS Employee filters, separate notes, QR report, contacts, draft and reset");

  const tech = await login(browser, "TECH-3002", 390);
  await tech.getByText("ECM-2026-0002").waitFor();
  assert.equal(await tech.getByText(title).count(), 0);
  const manager = await login(browser, "MGR-2002", 1280);
  await manager.getByText(title, { exact: true }).click();
  await manager.getByLabel("Complaint priority").selectOption("high");
  const approved = await submitAction(manager, "Approve & Send to Technicians", "/verify");
  assert.equal(approved.priority, "high");
  assert.equal(approved.status, "approved");
  await tech.getByText("New approved complaint").waitFor({timeout: 15000});
  await click(tech, "Dismiss");
  await click(tech, /Available in Your Department 1/);
  await tech.getByText(/Showing 1 of/).waitFor();
  await tech.getByText(title, { exact: true }).click();
  await submitAction(tech, "Accept Job", "/claim");
  await submitAction(tech, "Waiting for Parts", "/technician-status");
  await click(tech, "Close complaint details");
  await click(tech, "Home");
  await click(tech, /Active Tasks 1/);
  await tech.getByText(title, { exact: true }).click();
  await tech.getByPlaceholder(/Describe root cause/).fill("Replaced screen and tested.");
  const resolved = await submitAction(tech, "Mark Resolved", "/technician-status");
  assert.equal(resolved.status, "resolved");
  assert.equal(await button(tech, "Raise Dispute").count(), 0);
  await emp.reload();
  await emp.getByLabel("Search complaints").fill("AST-PRN-03");
  await emp.getByText(title, { exact: true }).click();
  await click(emp, "Raise Dispute");
  await emp.getByLabel("Dispute reason").fill("Screen still flickers during printing");
  const dispute = await submitAction(emp, "Submit Dispute", "/confirm");
  assert.equal(dispute.status, "reopened");
  console.log("PASS Manager approval, priority, technician alert, queue, parts, resolution and dispute");

  const admin = await login(browser, "ADM-0001", 1366);
  await click(admin, "QR Assets");
  await admin.getByRole("searchbox").fill("AST-PRN-03");
  await admin.getByText("AST-PRN-03").waitFor();
  assert.equal(await admin.getByText("AST-HVAC-01").count(), 0);
  await click(admin, "Admin Console");
  await admin.getByText("Password Reset Requests").waitFor();
  await click(admin.getByRole("row").filter({ hasText: "EMP-1001" }), "Reset password");
  await admin.getByRole("dialog").waitFor();
  await admin.keyboard.press("Escape");
  await admin.setViewportSize({ width: 320, height: 720 });
  await checkWidth(admin, "admin mobile");
  await admin.getByLabel("Appearance").selectOption("dark");
  await admin.reload();
  await admin.getByText(title, { exact: true }).waitFor();
  assert.equal(await admin.getByLabel("Appearance").inputValue(), "dark");
  await checkWidth(admin, "dark dashboard");
  const head = await login(browser, "HEAD-4001", 1366);
  const download = head.waitForEvent("download");
  await click(head, "Export CSV");
  assert.equal(await (await download).failure(), null);
  await head.setViewportSize({ width: 360, height: 800 });
  await checkWidth(head, "reports");
  console.log("PASS Admin search, reset dialog, night mode, department head reports and CSV");

  await emp.route("**/api/auth/me", route => route.abort());
  await emp.reload();
  await emp.getByText("Couldn’t reconnect to ECMMS").waitFor();
  await emp.unroute("**/api/auth/me");
  await click(emp, "Retry");
  await emp.getByText(title, { exact: true }).waitFor();
  await click(emp, /Alerts/);
  await emp.route("**/api/notifications/read-all", route => route.fulfill({status:503}));
  await click(emp, "Mark all read");
  await emp.getByText(/Couldn’t mark all notifications/).waitFor();
  await emp.unroute("**/api/notifications/read-all");
  await click(emp, "Mark all read");
  await button(emp, "Mark all read").waitFor({ state:"hidden" });
  await emp.route("**/api/auth/me", route => route.fulfill({ status: 401 }));
  await emp.reload();
  await emp.locator("#login-employee-id").waitFor();
  assert.equal(await emp.evaluate(() => localStorage.getItem("ecmms_access_token")), null);

  console.log("PASS Lost connection, retry, notification failure and invalid session");

  // Add real records only on the disposable local server started by the runner.
  const loginResult = await admin.request.post(url + "/api/auth/login", {
    data: { employee_id: "EMP-1001", password: "Pass@123" },
  });
  const headers = { Authorization: "Bearer " + (await loginResult.json()).access_token };
  for (let i = 0; i < 100; i++) {
    const result = await admin.request.post(url + "/api/complaints", {
      headers,
      data: {
        title: "History test " + i, category_id: ticket.category.id,
        location_building: "QA", location_room: "Lab", location_floor: "1",
        contact_email: "qa@example.com", contact_phone: "12345",
      },
    });
    assert.equal(result.status(), 201);
  }
  await admin.reload();
  await admin.getByText("Showing 100 of 100 loaded complaints").waitFor();
  await admin.getByLabel("Search complaints").fill(title);
  await admin.getByText("Showing 0 of 100 loaded complaints").waitFor();
  await click(admin, "Load older complaints");
  await admin.getByText("Showing 1 of 109 complaints").waitFor();
  await admin.getByText(title, { exact: true }).waitFor();
  await click(admin, "Latest 100 only");
  await admin.getByText("Showing 0 of 100 loaded complaints").waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS Searching and switching between recent and older complaints");
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
