import crypto from "node:crypto";
import { devices, expect, test, type BrowserContext, type Page } from "@playwright/test";

const MOCK_BACKEND_URL = `http://127.0.0.1:${process.env.MOCK_BACKEND_PORT || 18080}`;
const E2E_SECRET = "e2e-test-secret";

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function signViewerSessionCookie(): string {
  const payload = toBase64Url(
    JSON.stringify({
      mode: "user",
      id: "e2e-user-1",
      email: "e2e@example.com",
      name: "Tester E2E",
      color: "#38bdf8",
      createdAt: Date.now(),
      backendToken: "e2e-backend-token",
      exp: Date.now() + 3600_000,
    }),
  );
  const sig = crypto
    .createHmac("sha256", `rapphim-viewer:${E2E_SECRET}`)
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

function signAdultGateCookie(): string {
  const payload = toBase64Url(
    JSON.stringify({
      userId: "e2e-user-1",
      backendGateToken: "e2e-gate-token",
      exp: Date.now() + 3600_000,
    }),
  );
  const sig = crypto
    .createHmac("sha256", `rapphim-adult-gate:${E2E_SECRET}`)
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

async function seedAdultAuthCookies(context: BrowserContext, baseURL: string) {
  const url = new URL(baseURL);
  await context.addCookies([
    {
      name: "rapphim_viewer_session",
      value: signViewerSessionCookie(),
      domain: url.hostname,
      path: "/",
    },
    {
      name: "rapphim_adult_gate",
      value: signAdultGateCookie(),
      domain: url.hostname,
      path: "/",
    },
  ]);
}

async function updateMockConfig(patch: {
  theme?: Record<string, unknown>;
  adult?: Record<string, unknown>;
}) {
  await fetch(`${MOCK_BACKEND_URL}/__e2e/config`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
}

async function resetMockConfig() {
  await fetch(`${MOCK_BACKEND_URL}/__e2e/reset`, { method: "POST" });
}

function trackVideoRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("mock-preview")) {
      urls.push(req.url());
    }
  });
  return urls;
}

test.beforeEach(async () => {
  await resetMockConfig();
});

test.describe("Desktop Hover Preview", () => {
  test("Trang chu: hover >300ms opens popup & plays video; mouse leave removes preview video (CLS=0)", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await seedAdultAuthCookies(context, baseURL!);
    const page = await context.newPage();

    page.on("pageerror", (err) => console.log("[E2E pageerror]", err.message));
    await page.goto("/phimhay", { waitUntil: "load" });
    await page.waitForTimeout(600);

    const firstCard = page.locator("article").nth(1);
    await expect(firstCard).toBeVisible({ timeout: 10_000 });
    const initialBox = await firstCard.boundingBox();
    expect(initialBox).not.toBeNull();

    const videoReqs = trackVideoRequests(page);

    // Quick sweep (<300ms) khong duoc gui request video nao.
    await firstCard.hover();
    await page.waitForTimeout(120);
    await page.mouse.move(1200, 10);
    await page.waitForTimeout(320);
    expect(videoReqs.length).toBe(0);
    await expect(page.locator("[data-movie-preview-portal]")).toHaveCount(0);

    // Hover >300ms mo popup & phat video trong popup.
    await firstCard.hover();
    const dialog = page.locator('[data-movie-preview-portal][role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 3000 });
    const popupVideo = dialog.locator("video");
    await expect(popupVideo).toBeVisible({ timeout: 3000 });
    await expect
      .poll(async () => popupVideo.evaluate((el: HTMLVideoElement) => el.readyState))
      .toBeGreaterThanOrEqual(2);
    expect(videoReqs.length).toBeGreaterThan(0);

    // Kiem tra the goc khong bi dich chuyen layout (CLS = 0).
    const boxDuringHover = await firstCard.boundingBox();
    expect(boxDuringHover?.width).toBeCloseTo(initialBox!.width, 1);
    expect(boxDuringHover?.height).toBeCloseTo(initialBox!.height, 1);

    // Roi chuot -> popup va preview <video> bi go bo hoan toan khoi DOM.
    await page.mouse.move(1200, 10);
    await expect(dialog).toHaveCount(0, { timeout: 2000 });
    await expect(page.locator("video")).toHaveCount(0);

    await context.close();
  });

  test("/phim18: hover >300ms starts inline video without popup; quick sweep = 0 requests; leave = 0 videos", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await seedAdultAuthCookies(context, baseURL!);
    const page = await context.newPage();

    const videoReqs = trackVideoRequests(page);
    await page.goto("/phim18", { waitUntil: "domcontentloaded" });

    const firstCard = page.locator("article").nth(1);
    await expect(firstCard).toBeVisible({ timeout: 10_000 });
    const initialBox = await firstCard.boundingBox();

    // Quick sweep (<300ms) -> 0 video requests.
    await firstCard.hover();
    await page.waitForTimeout(120);
    await page.mouse.move(1200, 10);
    await page.waitForTimeout(320);
    expect(videoReqs.length).toBe(0);

    // Hover >300ms -> phat inline ngay trong card, khong mo popup dialog.
    await firstCard.hover();
    const inlineVideo = firstCard.locator("video");
    await expect(inlineVideo).toBeVisible({ timeout: 3000 });
    await expect
      .poll(async () => inlineVideo.evaluate((el: HTMLVideoElement) => el.readyState))
      .toBeGreaterThanOrEqual(2);
    await expect(page.locator('[data-movie-preview-portal][role="dialog"]')).toHaveCount(0);

    // Kiem tra CLS = 0.
    const boxAfter = await firstCard.boundingBox();
    expect(boxAfter?.height).toBeCloseTo(initialBox!.height, 1);

    // Roi chuot -> 0 preview <video> trong DOM.
    await page.mouse.move(1200, 10);
    await expect(page.locator("article video")).toHaveCount(0, { timeout: 2000 });

    await context.close();
  });
});

test.describe("Mobile Touch & Viewport Preview", () => {
  test("Trang chu: tap opens popup & plays video; swipe scroll does not open popup", async ({
    browser,
    baseURL,
  }) => {
    const pixel = devices["Pixel 7"];
    const context = await browser.newContext({
      ...pixel,
      baseURL,
    });
    await seedAdultAuthCookies(context, baseURL!);
    const page = await context.newPage();
    page.on("pageerror", (err) => console.log("[E2E pageerror]", err.message));
    await page.goto("/phimhay", { waitUntil: "load" });
    await page.waitForTimeout(600);

    const firstCard = page.locator("article").first();
    await expect(firstCard).toBeVisible({ timeout: 10_000 });
    const box = await firstCard.boundingBox();
    expect(box).not.toBeNull();

    // Swipe scroll (>10px) khong duoc mo popup.
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return;
        el.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            pointerType: "touch",
            clientX: x,
            clientY: y,
          }),
        );
        el.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            pointerType: "touch",
            clientX: x,
            clientY: y - 40,
          }),
        );
        el.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            pointerType: "touch",
            clientX: x,
            clientY: y - 40,
          }),
        );
      },
      { x: cx, y: cy },
    );
    await expect(page.locator('[data-movie-preview-portal][role="dialog"]')).toHaveCount(0);

    // Tap len card -> mo popup mobile & phat video ben trong popup.
    await firstCard.tap();
    const dialog = page.locator('[data-movie-preview-portal][role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 3000 });
    const popupVideo = dialog.locator("video");
    await expect(popupVideo).toBeVisible({ timeout: 3000 });
    await expect
      .poll(async () => popupVideo.evaluate((el: HTMLVideoElement) => el.readyState))
      .toBeGreaterThanOrEqual(2);

    await context.close();
  });

  test("/phim18: viewport mode plays at most 1 centered card & longpress activates at 500ms", async ({
    browser,
    baseURL,
  }) => {
    const pixel = devices["Pixel 7"];

    // 1. Kiem tra che do viewport: toi da 1 card phat khi o giua man hinh.
    const ctxViewport = await browser.newContext({ ...pixel, baseURL });
    await seedAdultAuthCookies(ctxViewport, baseURL!);
    const pageViewport = await ctxViewport.newPage();
    await pageViewport.goto("/phim18", { waitUntil: "domcontentloaded" });

    // Cuon xuong khu vuc danh sach AdultVideoCard de kich hoat IntersectionObserver + 250ms settle.
    const firstAdultCard = pageViewport.locator("article").first();
    await expect(firstAdultCard).toBeVisible({ timeout: 10_000 });
    await firstAdultCard.scrollIntoViewIfNeeded();
    await pageViewport.waitForTimeout(500);

    await expect
      .poll(async () => pageViewport.locator("article video").count(), { timeout: 3000 })
      .toBeLessThanOrEqual(1);
    await expect(pageViewport.locator("article video")).toHaveCount(1, { timeout: 3000 });
    await ctxViewport.close();

    // 2. Kiem tra che do longpress: nhan giu 500ms moi kich hoat inline video.
    await updateMockConfig({ adult: { adultPreviewMobileMode: "longpress" } });
    const ctxLongPress = await browser.newContext({ ...pixel, baseURL });
    await seedAdultAuthCookies(ctxLongPress, baseURL!);
    const pageLongPress = await ctxLongPress.newPage();
    await pageLongPress.goto("/phim18", { waitUntil: "domcontentloaded" });

    const card = pageLongPress.locator("article").first();
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card.scrollIntoViewIfNeeded();
    await pageLongPress.waitForTimeout(350);
    await expect(pageLongPress.locator("article video")).toHaveCount(0);

    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    const x = box!.x + box!.width / 2;
    const y = box!.y + box!.height / 3;

    await pageLongPress.evaluate(
      ({ px, py }) => {
        const target = document.elementFromPoint(px, py);
        if (!target) return;
        target.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            pointerType: "touch",
            clientX: px,
            clientY: py,
          }),
        );
      },
      { px: x, py: y },
    );

    // Truoc 500ms chua kich hoat.
    await pageLongPress.waitForTimeout(250);
    await expect(card.locator("video")).toHaveCount(0);

    // Sau 500ms kich hoat inline video.
    await expect(card.locator("video")).toBeVisible({ timeout: 2000 });
    await ctxLongPress.close();
  });
});
