// Smoke test of the core journey against a running app (default http://localhost:3000).
// Usage: node e2e/smoke.mjs   (CHROME_PATH=/path/to/chrome to override)
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const OUT = process.env.SHOTS ?? "/tmp/shots";
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });

async function login(email, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGE ERROR", email, e.message));
  await page.goto(`${BASE}/login`);
  await page.fill('input[autocomplete="username"]', email.replace(/@teamflow\.local$/, ""));
  await page.fill('input[type="password"]', "teamflow-demo");
  await page.click('button:has-text("Sign in")');
  await page.waitForURL("**/dashboard");
  return page;
}

const check = (cond, msg) => { if (!cond) { console.log("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); };

// management opens the Team Board first, then a supervisor completes a task
const mgr = await login("manager@teamflow.local");
await mgr.waitForSelector("text=Needs attention");
await mgr.screenshot({ path: `${OUT}/01-manager-dashboard.png`, fullPage: true });
check(await mgr.locator("text=Supervisor performance").count() === 1, "manager dashboard renders performance table");

await mgr.goto(`${BASE}/team?layout=kanban`);
await mgr.waitForSelector('section[aria-label="Completed column"]');
const mgrCompletedBefore = Number(await mgr.locator('section[aria-label="Completed column"] header span.rounded-full').last().innerText());

const sup = await login("supervisor.a@teamflow.local");
await sup.screenshot({ path: `${OUT}/02-supervisor-dashboard.png`, fullPage: true });
await sup.goto(`${BASE}/board`);
await sup.waitForSelector('section[aria-label="Not Started column"]');
await sup.screenshot({ path: `${OUT}/03-supervisor-board.png`, fullPage: true });
const firstComplete = sup.locator('section[aria-label="Not Started column"] button[aria-label^="Mark"]').first();
const title = (await firstComplete.getAttribute("aria-label")).replace(/^Mark "|" completed$/g, "");
await firstComplete.click();
await sup.waitForSelector(`text=Completed "${title}"`);
check(await sup.locator(`section[aria-label="Completed column"] >> text=${title}`).count() > 0, `one-click complete moves "${title}" to Completed`);

// realtime: manager's board updates without reload
await mgr.waitForTimeout(3500);
const mgrCompletedAfter = Number(await mgr.locator('section[aria-label="Completed column"] header span.rounded-full').last().innerText());
check(mgrCompletedAfter === mgrCompletedBefore + 1, `manager board updated live (${mgrCompletedBefore} -> ${mgrCompletedAfter})`);

// blocker flow via drawer
const card = sup.locator('section[aria-label="Not Started column"] [aria-roledescription="Draggable task"]').first();
if (await card.count()) {
  await card.click();
  await sup.click('div[role="dialog"] button:has-text("Blocked")');
  await sup.fill('textarea', "Waiting on WFM export");
  await sup.click('button:has-text("Mark blocked")');
  await sup.waitForTimeout(1500);
  check(await sup.locator("text=Waiting on WFM export").count() > 0, "blocker reason recorded and shown");
  await sup.keyboard.press("Escape");
}

// supervisor cannot open another supervisor's board (falls back to own)
await sup.goto(`${BASE}/board?user=10000000-0000-4000-a000-000000000004`);
check(await sup.locator("text=Choose person").count() === 0, "supervisor has no person switcher");
await sup.goto(`${BASE}/team`);
check(sup.url().endsWith("/board"), "supervisor redirected away from Team Board");

await mgr.goto(`${BASE}/team`);
await mgr.waitForSelector("text=Supervisor swimlanes");
await mgr.locator('button[aria-expanded="false"]').first().click();
await mgr.screenshot({ path: `${OUT}/04-team-swimlanes.png`, fullPage: true });
await mgr.goto(`${BASE}/recurring`);
await mgr.screenshot({ path: `${OUT}/05-recurring.png` });

// mobile: status change without dragging
const mob = await login("supervisor.b@teamflow.local", { width: 390, height: 844 });
await mob.goto(`${BASE}/board`);
const sel = mob.locator('section[aria-label="Not Started column"] select').first();
if (await sel.count()) {
  await sel.selectOption("in_progress");
  await mob.waitForTimeout(1500);
  check(await mob.locator('section[aria-label="In Progress column"] [aria-roledescription="Draggable task"]').count() > 0, "mobile status change via select");
}
await mob.screenshot({ path: `${OUT}/06-mobile-board.png`, fullPage: true });
await browser.close();

// admin creates a username login in the app; the new user can sign in; deactivation blocks sign-in
{
  const b2 = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const adminCtx = await b2.newContext({ viewport: { width: 1440, height: 900 } });
  const admin = await adminCtx.newPage();
  await admin.goto(`${BASE}/login`);
  await admin.fill('input[autocomplete="username"]', "admin");
  await admin.fill('input[type="password"]', "teamflow-demo");
  await admin.click('button:has-text("Sign in")');
  await admin.waitForURL("**/dashboard");
  await admin.goto(`${BASE}/users`);
  const uname = `e2e.${Date.now().toString(36)}`;
  await admin.click('button:has-text("Add user")');
  await admin.fill('input[placeholder="e.g. Maria Santos"]', "E2E Supervisor");
  await admin.fill('input[placeholder="e.g. supervisor.a"]', uname);
  const dialog = admin.locator('div[role="dialog"]');
  const pw = await dialog.locator("input.font-mono").inputValue();
  await dialog.locator('button:has-text("Create user")').click();
  await admin.waitForSelector("text=User created");
  check(await admin.locator(`text=Username: ${uname}`).count() === 1, "admin created username login in the app");
  await admin.screenshot({ path: `${OUT}/07-users.png` });

  const tryLogin = async () => {
    const ctx = await b2.newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}/login`);
    await p.fill('input[autocomplete="username"]', uname);
    await p.fill('input[type="password"]', pw);
    await p.click('button:has-text("Sign in")');
    const ok = await p.waitForURL("**/dashboard", { timeout: 8000 }).then(() => true, () => false);
    await ctx.close();
    return ok;
  };
  check(await tryLogin(), "new user signs in with username + password");
  await admin.click('button:has-text("Done")');
  await admin.locator("tr", { hasText: "E2E Supervisor" }).locator('button:has-text("Deactivate")').click();
  await admin.waitForSelector("text=E2E Supervisor deactivated");
  check(!(await tryLogin()), "deactivated user cannot sign in");
  await b2.close();
}

// time zones, larger Quick Add, editing a recurring deliverable
{
  const b3 = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const signIn = async (u) => {
    const p = await (await b3.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await p.goto(`${BASE}/login`);
    await p.fill('input[autocomplete="username"]', u);
    await p.fill('input[type="password"]', "teamflow-demo");
    await p.click('button:has-text("Sign in")');
    await p.waitForURL("**/dashboard");
    return p;
  };
  const ph = await signIn("supervisor.a"); // lives in Manila, works US Eastern hours
  await ph.goto(`${BASE}/board`);
  await ph.waitForSelector("text=Your time:");
  check(await ph.locator("span", { hasText: /[AP]M ET/ }).count() > 0 && await ph.locator("span", { hasText: /Your time: .*PHT/ }).count() > 0, "PH supervisor sees team time (ET) and own local time (PHT)");
  await ph.screenshot({ path: `${OUT}/08-ph-supervisor-board.png` });
  await ph.click('button:has-text("Quick Add")');
  const box = await ph.locator('div[role="dialog"] > div.relative').boundingBox();
  const vis = await ph.locator('div[role="dialog"] button:has-text("Create task")').isVisible();
  check(box && box.width >= 700 && box.height >= 450 && vis, `Quick Add opens as a large dialog (${Math.round(box?.width ?? 0)}x${Math.round(box?.height ?? 0)}px, Create button visible: ${vis})`);
  await ph.screenshot({ path: `${OUT}/09-quick-add.png` });

  const us = await signIn("supervisor.d"); // US-based: no conversion needed
  await us.goto(`${BASE}/board`);
  check(await us.locator("text=Your time:").count() === 0, "US supervisor sees no extra conversion");

  const mgr2 = await signIn("manager");
  await mgr2.goto(`${BASE}/recurring`);
  await mgr2.locator('button[aria-label="Edit Review Quality Scores"]').first().click();
  const dlg = mgr2.locator('div[role="dialog"]');
  await dlg.locator('input').first().fill("Review Quality Scores (updated)");
  await dlg.locator('input[type="time"]').fill("13:00");
  await mgr2.screenshot({ path: `${OUT}/10-edit-recurring.png` });
  await dlg.locator('button:has-text("Save changes")').click();
  await mgr2.waitForSelector("text=Recurring deliverable updated");
  await mgr2.waitForTimeout(1000);
  check(await mgr2.locator("text=Review Quality Scores (updated)").count() > 0, "manager edited a recurring deliverable");
  await b3.close();
}
