import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function ready(page: Page): Promise<void> {
  await page.goto("./");
  await expect(page.locator("#latest")).toContainText("Welcome, this is a map of Discworld", { timeout: 30_000 });
}

/** Type a command like a player, wait for its answer, and return what the screen reader was given. */
async function run(page: Page, command: string, expected: string | RegExp): Promise<string> {
  const input = page.getByLabel("Input", { exact: true });
  const heading = command.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?,;:]+$/, "");
  await input.fill(command);
  await input.press("Enter");
  await expect(page.locator("#latest article h2")).toHaveText(`> ${heading}`);
  const latestText = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("#latest article p, #latest article li")].map((e) => e.textContent).join("\n"),
    );
  // The announcer must say exactly what the answer on the page shows.
  await expect.poll(async () => (await page.locator("#announcer").textContent()) === (await latestText())).toBe(true);
  const said = (await page.locator("#announcer").textContent()) ?? "";
  if (typeof expected === "string") expect(said).toContain(expected);
  else expect(said).toMatch(expected);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  return said;
}

async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

test("keyboard journey across the grid: look and move", async ({ page }) => {
  await ready(page);
  await expect(page.getByLabel("Input", { exact: true })).toBeFocused();
  await expect(page.locator("#latest")).toContainText("Type look, to hear where you are, starting over Ankh-Morpork.");
  await run(page, "help", "Type a command and press Enter.");
  const am = (await run(page, "look", /^Ankh-Morpork is here\./)).split("\n");
  expect(am).toContain("River: the river Ankh flows in from the east and out to the west.");
  expect(am.at(-1)).toBe("Row 188 of 251, column 60 of 292.");
  await run(page, "e", "Row 188 of 251, column 61 of 292.");
  await run(page, "east", /^Sto-Lat is here\./);
  await run(page, "w", "column 61 of 292");
  await run(page, "west", /^Ankh-Morpork is here\./);
  await run(page, "where", "Row 188 of 251, column 60 of 292.");
  await run(page, "east 2", /^You move 2 squares east\.\nSto-Lat is here\./);
  await run(page, "w 2", "Row 188 of 251, column 60 of 292.");
  // Room search is hidden on the grid.
  await run(page, "place drum", "I don't know the command place drum.");
  // Only the latest answer is on the page; there is no History section.
  await expect(page.locator("main article")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 2, name: "History" })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("the page loads only the small grid file, not the room database", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (r) => requested.push(new URL(r.url()).pathname));
  await ready(page);
  await run(page, "e 2", "Sto-Lat is here.");
  expect(requested.some((u) => /\/data\/grid\.[0-9a-f]+\.json$/.test(u))).toBe(true);
  expect(requested.filter((u) => /\.db$|\.wasm$|worker/.test(u))).toEqual([]);
});

test("the command box is the only thing that can take focus", async ({ page }) => {
  await ready(page);
  await run(page, "look", "Ankh-Morpork is here.");
  const focusable = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex], contenteditable")]
      .filter((el) => !el.hasAttribute("disabled") && el.tabIndex >= 0)
      .map((el) => el.id || el.tagName),
  );
  expect(focusable).toEqual(["cmd"]);
});

test("output is above the input box, which sits at the bottom with no visible label", async ({ page }) => {
  await ready(page);
  // A text box with a suggestion list is a combobox to screen readers.
  const input = page.getByRole("combobox", { name: "Input", exact: true });
  await expect(input).toBeFocused();
  const output = page.getByRole("region", { name: "Output", exact: true });
  await expect(output).toContainText("Welcome, this is a map of Discworld");
  // No description: screen readers would repeat it every time the input box gets focus.
  await expect(input).toHaveAccessibleDescription("");
  // The label is for screen readers only.
  const label = await page.locator("label[for=cmd]").boundingBox();
  expect(label === null || label.width <= 1).toBe(true);
  // Output comes before the input, on screen and in reading order.
  const order = await page.evaluate(() => {
    const out = document.getElementById("latest")!;
    const box = document.getElementById("cmd")!;
    return out.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  expect(order).toBeTruthy();
  const vh = page.viewportSize()!.height;
  const atBottom = async () => {
    const o = (await output.boundingBox())!;
    const i = (await input.boundingBox())!;
    expect(i.y).toBeGreaterThanOrEqual(o.y);
    expect(i.y + i.height).toBeGreaterThan(vh - 120); // near the bottom of the screen
    expect(i.y + i.height).toBeLessThanOrEqual(vh);
  };
  await atBottom();
  // A long answer scrolls the page, but the input box stays at the bottom.
  await run(page, "help", "Type a command and press Enter.");
  await page.mouse.wheel(0, 2000);
  await atBottom();
});

test("dictation-style input works", async ({ page }) => {
  await ready(page);
  await run(page, "East.", "column 61 of 292");
  await run(page, "West.", "Ankh-Morpork is here.");
  await run(page, "Look.", "Ankh-Morpork is here.");
  await run(page, "nrth", "Did you mean north?");
  await run(page, "Go north.", "Row 187 of 251, column 60 of 292.");
  await run(page, "Go 188 62.", /^You go to row 188, column 62\.\nSto-Lat is here\./);
});

test("up and down arrows recall commands and announce them", async ({ page }) => {
  await ready(page);
  const input = page.getByLabel("Input", { exact: true });
  const announcer = page.locator("#announcer");
  await input.press("ArrowUp");
  await expect(announcer).toHaveText("No earlier commands.");
  await run(page, "help", "Type a command and press Enter.");
  await run(page, "look", "Ankh-Morpork is here.");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("look");
  await expect(announcer).toHaveText("Previous command: look");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("help");
  await expect(announcer).toHaveText("Previous command: help");
  await input.press("ArrowUp");
  await expect(announcer).toHaveText("No earlier commands.");
  await input.press("ArrowDown");
  await expect(announcer).toHaveText("Next command: look");
  await input.press("ArrowDown");
  await expect(input).toHaveValue("");
  await expect(announcer).toHaveText("Blank.");
  await input.press("ArrowDown");
  await expect(announcer).toHaveText("No later commands.");
});

test("earlier commands are offered as suggestions on the input box", async ({ page }) => {
  await ready(page);
  const input = page.getByLabel("Input", { exact: true });
  const options = () => page.locator("#cmd-recent option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  await expect(input).toHaveAttribute("list", "cmd-recent");
  await expect(input).not.toHaveAttribute("autocomplete", "off");
  expect(await options()).toEqual([]);
  await run(page, "look", "Ankh-Morpork is here.");
  await run(page, "help", "Type a command and press Enter.");
  await run(page, "look", "Ankh-Morpork is here.");
  // Most recent first, each command once.
  expect(await options()).toEqual(["look", "help"]);
  // With part of a command typed, the arrow keys are left to the browser's suggestion list.
  await input.fill("lo");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("lo");
});

test("the voice starts off, and Escape turns it on and off", async ({ page }) => {
  await ready(page);
  const input = page.getByLabel("Input", { exact: true });
  const announcer = page.locator("#announcer");
  await run(page, "settings", "Built-in voice off");
  await input.press("Escape");
  await expect(announcer).toHaveText(/^Voice on\. Press Escape to turn it off\./);
  await run(page, "settings", "Built-in voice on");
  await input.press("Escape");
  await expect(announcer).toHaveText("Voice off. Press Escape to turn it on again.");
  await run(page, "voice on", "Voice on");
  // The choice is remembered.
  await page.reload();
  await expect(page.locator("#latest")).toContainText("Welcome, this is a map of Discworld", { timeout: 30_000 });
  await run(page, "settings", "Built-in voice on");
});

test("the built-in voice says Voice off before it goes quiet", async ({ page }) => {
  // Record what the built-in voice is asked to say instead of playing it.
  await page.addInitScript(() => {
    const w = window as unknown as { spoken: string[] };
    w.spoken = [];
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => void w.spoken.push(u.text);
    window.speechSynthesis.cancel = () => undefined;
  });
  await ready(page);
  test.skip(!(await page.evaluate(() => "speechSynthesis" in window)), "no built-in voice in this browser");
  const input = page.getByLabel("Input", { exact: true });
  const lastSpoken = () => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.at(-1));
  // Off by default: nothing is spoken until it is turned on.
  await run(page, "help", "Type a command and press Enter.");
  expect(await lastSpoken()).toBeUndefined();
  await input.press("Escape");
  await expect.poll(lastSpoken).toBe("Voice on.");
  await run(page, "help", "Type a command and press Enter.");
  await expect.poll(lastSpoken).toContain("help.html");
  await input.press("Escape");
  await expect.poll(lastSpoken).toBe("Voice off.");
  await run(page, "help", "Type a command and press Enter.");
  await expect.poll(lastSpoken).toBe("Voice off."); // nothing spoken while it is off
  await input.press("Escape");
  await expect.poll(lastSpoken).toBe("Voice on.");
  await run(page, "voice off", "Voice off");
  await expect.poll(lastSpoken).toBe("Voice off.");
});

test("map on shows a picture of the squares around you, which follows you and is never focusable", async ({ page }, info) => {
  await ready(page);
  const figure = page.locator("#map-view");
  const canvas = page.getByRole("img", { name: /^Map picture:/ });
  await expect(figure).toBeHidden();
  await run(page, "map on", "Map on.");
  await expect(figure).toBeVisible();
  await expect(canvas).toHaveAccessibleName("Map picture: row 188 of 251, column 60 of 292, outlined in yellow.");
  await expect(page.locator("#map-caption")).toContainText("Your square, row 188, column 60, is outlined in yellow.");
  // Quow's map is drawn: the canvas is not all black.
  await expect.poll(() => page.evaluate(() => {
    const c = document.getElementById("map-canvas") as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
    return lit;
  })).toBeGreaterThan(1000);
  await run(page, "e", "column 61 of 292");
  await expect(canvas).toHaveAccessibleName("Map picture: row 188 of 251, column 61 of 292, outlined in yellow.");
  const focusable = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, canvas, [tabindex]")]
      .filter((el) => el.tabIndex >= 0)
      .map((el) => el.id),
  );
  expect(focusable).toEqual(["cmd"]);
  await expectNoAxeViolations(page);
  if (info.project.name === "desktop") await page.screenshot({ path: "test-results/map-on.png" });
  // Remembered after a reload, and hidden again with map off.
  await page.reload();
  await expect(page.locator("#latest")).toContainText("Welcome, this is a map of Discworld", { timeout: 30_000 });
  await expect(figure).toBeVisible();
  await run(page, "map off", "Map off.");
  await expect(figure).toBeHidden();
});

test("a room link does not open room navigation, which is hidden", async ({ page }) => {
  await page.goto("./#room=801621fc9307a20a40cb01f59c9f97590d685ad5");
  await expect(page.locator("#latest")).toContainText("Welcome, this is a map of Discworld", { timeout: 30_000 });
  await expect(page.locator("#latest")).not.toContainText("western part of the Mended Drum");
});

test("no horizontal scrolling at 320px wide", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await ready(page);
  await run(page, "look", "Ankh-Morpork is here.");
  await run(page, "help north", "A direction: Move across the map of the Disc, one square or several.");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await page.getByLabel("Input", { exact: true }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test("help page renders every command and passes axe", async ({ page }) => {
  await page.goto("./help.html");
  await expect(page.getByRole("heading", { level: 4, name: "A direction" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 4, name: "look" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Speech and settings" })).toBeVisible();
  // Room commands are hidden on the grid.
  await expect(page.getByRole("heading", { level: 4, name: "place" })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("world page has the world overview, and passes axe", async ({ page }) => {
  await page.goto("./world.html");
  await expect(page.getByRole("heading", { level: 1, name: "Overview of the Discworld" })).toBeVisible();
  await expect(page.locator("main p").first()).toHaveText("You are looking at a map of the Discworld.");
  await expect(page.getByRole("link")).toHaveCount(0);
  await expect(page.getByText("with Bes Pelargic, capital of the Agatean Empire.")).toBeVisible();
  await expectNoAxeViolations(page);
});

test("works offline after the first visit", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop", "offline check runs once");
  await ready(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator("#latest")).toContainText("Welcome, this is a map of Discworld", { timeout: 30_000 });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#latest")).toContainText("Welcome, this is a map of Discworld", { timeout: 30_000 });
  await run(page, "look", "Ankh-Morpork is here.");
  await run(page, "e", "column 61 of 292");
});
