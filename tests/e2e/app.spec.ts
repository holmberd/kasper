import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function ready(page: Page): Promise<void> {
  await page.goto("./");
  await expect(page.locator("#latest")).toContainText("Welcome, this is a text map", { timeout: 30_000 });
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

test("keyboard journey: search, select, walk, back, direction, look", async ({ page }) => {
  await ready(page);
  await expect(page.getByLabel("Input", { exact: true })).toBeFocused();
  await run(page, "help", "Type a command and press Enter.");
  await run(page, "place mended drum", /\d+ rooms match mended drum/);
  const bar = await run(page, "2", "bar of the Mended Drum");
  const barLines = bar.split("\n");
  expect(barLines.slice(0, 3)).toEqual([
    "bar of the Mended Drum.",
    "Inside.",
    "Ankh-Morpork Buildings. Part of Ankh-Morpork, south of centre.",
  ]);
  expect(barLines[barLines.length - 1]).toBe("There are four obvious exits: north, south, west and up.");
  expect(bar).toContain("Streets nearby: Short Street, 2 rooms south;");
  await expect(page).toHaveTitle("bar of the Mended Drum – Discworld Map Reader");
  await expect(page).toHaveURL(/#room=964ea3c5f971d538232e683612cd41900c232bdd$/);
  await run(page, "w", "western part of the Mended Drum");
  await run(page, "back", "bar of the Mended Drum");
  await run(page, "direction ephebe", /^Ephebe is to the southwest, \d+ rooms away\./);
  await run(page, "place ephebe", "Result 123 is the place shortcut for Ephebe.");
  await run(page, "123", "Impartiality Avenue");
  await run(page, "where", "\nEphebe, ");
  // Only the latest answer is on the page; there is no History section.
  await expect(page.locator("main article")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 2, name: "History" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Latest" })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("the command box is the only thing that can take focus", async ({ page }) => {
  await ready(page);
  await run(page, "place drum", "Result 16 is the place shortcut for The Drum.");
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
  await expect(output).toContainText("Welcome, this is a text map");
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
  await run(page, "Place mended drum.", /rooms match mended drum/);
  await run(page, "Two.", "bar of the Mended Drum");
  await run(page, "North.", "toilets of the Mended Drum");
  await run(page, "Back.", "bar of the Mended Drum");
  await run(page, "nrth", "Did you mean north?");
});

test("up and down arrows recall commands and announce them", async ({ page }) => {
  await ready(page);
  const input = page.getByLabel("Input", { exact: true });
  const announcer = page.locator("#announcer");
  await input.press("ArrowUp");
  await expect(announcer).toHaveText("No earlier commands.");
  await run(page, "help", "Type a command and press Enter.");
  await run(page, "place drum", "15 rooms match drum.");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("place drum");
  await expect(announcer).toHaveText("Previous command: place drum");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("help");
  await expect(announcer).toHaveText("Previous command: help");
  await input.press("ArrowUp");
  await expect(announcer).toHaveText("No earlier commands.");
  await input.press("ArrowDown");
  await expect(announcer).toHaveText("Next command: place drum");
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
  await run(page, "place drum", "15 rooms match drum.");
  await run(page, "help", "Type a command and press Enter.");
  await run(page, "place drum", "15 rooms match drum.");
  // Most recent first, each command once.
  expect(await options()).toEqual(["place drum", "help"]);
  // With part of a command typed, the arrow keys are left to the browser's suggestion list.
  await input.fill("pla");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("pla");
});

test("the voice starts on, and Escape turns it off and on", async ({ page }) => {
  await ready(page);
  await expect(page.locator("#latest")).toContainText("The built-in voice is on. Disable it by typing voice off. Type help voice for more voice commands.");
  const input = page.getByLabel("Input", { exact: true });
  const announcer = page.locator("#announcer");
  await run(page, "settings", "Built-in voice on");
  await input.press("Escape");
  await expect(announcer).toHaveText("Voice off. Press Escape to turn it on again.");
  await run(page, "settings", "Built-in voice off");
  await input.press("Escape");
  await expect(announcer).toHaveText(/^Voice on\. Press Escape to turn it off\./);
  await run(page, "voice off", "Voice off");
  // The choice is remembered.
  await page.reload();
  await expect(page.locator("#latest")).toContainText("The built-in voice is off. Enable it by typing voice on. Type help voice for more voice commands.", { timeout: 30_000 });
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
  // On by default: answers are spoken.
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

test("browser Back returns to the previous room", async ({ page }) => {
  await ready(page);
  await run(page, "place drum", "15 rooms match drum.");
  await run(page, "15", "north end of Short Street outside the Mended Drum");
  await run(page, "n", "entrance to the Mended Drum");
  await page.goBack();
  await expect(page.locator("#announcer")).toContainText("north end of Short Street outside the Mended Drum");
  await expect(page.locator("#latest article h2")).toHaveText("Room");
});

test("a room link opens that room", async ({ page }) => {
  await page.goto("./#room=801621fc9307a20a40cb01f59c9f97590d685ad5");
  await expect(page.locator("#latest")).toContainText("western part of the Mended Drum", { timeout: 30_000 });
  await expect(page.locator("#latest article h2")).toHaveText("Room");
});

test("no horizontal scrolling at 320px wide", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await ready(page);
  await run(page, "place kings road", /rooms match kings road/);
  await run(page, "help place", "Place: Find rooms by name");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await page.getByLabel("Input", { exact: true }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test("help page renders every command and passes axe", async ({ page }) => {
  await page.goto("./help.html");
  await expect(page.getByRole("heading", { level: 4, name: "place" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Speech and settings" })).toBeVisible();
  await expectNoAxeViolations(page);
});

test("world page has the world overview and every region, and passes axe", async ({ page }) => {
  await page.goto("./world.html");
  await expect(page.getByRole("heading", { level: 1, name: "Overview of the Discworld" })).toBeVisible();
  await expect(page.locator("main p").nth(1)).toHaveText("You are looking at a map of the Discworld.");
  await expect(page.getByText("lies the continent of Fourecks.")).toBeVisible();
  // The app's "Type overview followed by a region" line is replaced by the regions themselves.
  await expect(page.getByText("Type overview followed by a region")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 3, name: "Uberwald" })).toBeVisible();
  await expectNoAxeViolations(page);
});

test("works offline after the first visit", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop", "offline check runs once");
  await ready(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator("#latest")).toContainText("Welcome, this is a text map", { timeout: 30_000 });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#latest")).toContainText("Welcome, this is a text map", { timeout: 30_000 });
  await run(page, "place drum", "15 rooms match drum.");
  await run(page, "2", "bar of the Mended Drum");
});
