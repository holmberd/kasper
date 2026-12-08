/** Page wiring: one input box in, plain text out. */
import "./styles.css";
import { Engine, replyText, type Reply } from "./commands/engine";
import { openRemoteStore } from "./db/client";
import { CommandHistory } from "./ui/history";
import { Output } from "./ui/output";
import { MapView } from "./ui/map-view";
import { loadSettings, saveSettings } from "./ui/settings";
import { Speech } from "./ui/speech";

const APP_TITLE = "Discworld Map Reader";

const form = document.getElementById("command-form") as HTMLFormElement;
const input = document.getElementById("cmd") as HTMLInputElement;
const suggestions = document.getElementById("cmd-recent") as HTMLDataListElement;
const output = new Output(
  document.getElementById("latest")!,
  document.getElementById("announcer")!,
);

const mapView = new MapView(
  document.getElementById("map-view")!,
  document.getElementById("map-canvas") as HTMLCanvasElement,
  document.getElementById("map-caption")!,
);

const settings = loadSettings();
const speech = new Speech(settings);
const recall = new CommandHistory();
let engine: Engine | null = null;
let busy: Promise<void> = Promise.resolve();
/** True while the arrow keys are stepping through earlier commands. */
let recalling = false;

function roomHashFromUrl(): string | null {
  const m = location.hash.match(/^#room=([0-9a-f]{40})$/i);
  return m ? m[1].toLowerCase() : null;
}

function show(reply: Reply, fromBrowserHistory = false): void {
  output.show(reply);
  void mapView.update(engine?.gridView ?? null, settings.showMap);
  if (reply.room) {
    document.title = `${reply.room.short} – ${APP_TITLE}`;
    if (!fromBrowserHistory && roomHashFromUrl() !== reply.room.hash) {
      window.history.pushState({ room: reply.room.hash }, "", `#room=${reply.room.hash}`);
    }
  }
  if (reply.speak) speech.speak(replyText(reply));
}

form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const text = input.value;
  input.value = "";
  input.focus();
  if (!text.trim()) return;
  recall.add(text);
  recalling = false;
  updateSuggestions();
  // Must run inside the submit event so iOS Safari allows speech afterwards.
  if (settings.voice.enabled || /^\s*(voice|speech)\s+on\b/i.test(text)) speech.prime();
  if (!engine) {
    output.show({ heading: text.trim(), blocks: [{ kind: "p", text: "The map data is still loading. Please wait a moment and try again." }], speak: true });
    return;
  }
  const e = engine;
  // Run commands one at a time, in the order typed.
  busy = busy.then(async () => {
    try {
      show(await e.run(text));
    } catch (err) {
      output.show({ heading: text.trim(), blocks: [{ kind: "p", text: `Something went wrong: ${err instanceof Error ? err.message : String(err)}` }], speak: true });
    }
  });
});

input.addEventListener("keydown", (ev) => {
  // Browsers only let a page speak after a key press or tap. If the welcome could not be spoken
  // on load, say it on the first key press (Escape turns the voice off instead; Enter runs a command).
  if (speech.blocked && ev.key !== "Escape" && ev.key !== "Enter" && engine && settings.voice.enabled) {
    speech.blocked = false;
    speech.prime();
    speech.speak(replyText(engine.welcome()));
  }
  if (ev.key === "Escape") {
    ev.preventDefault();
    toggleVoice();
  } else if ((ev.key === "ArrowUp" || ev.key === "ArrowDown") && (recalling || input.value === "")) {
    // With part of a command typed, the arrows are left to the browser, to move through its suggestions.
    ev.preventDefault();
    recalling = true;
    const up = ev.key === "ArrowUp";
    const text = up ? recall.previous(input.value) : recall.next();
    if (text !== null) {
      input.value = text;
      input.setSelectionRange(text.length, text.length);
    }
    if (text === null) sayRecall(up ? "No earlier commands." : "No later commands.");
    else if (!text) sayRecall("Blank.");
    else sayRecall(`${up ? "Previous" : "Next"} command: ${text}`);
  }
});

input.addEventListener("input", () => {
  recalling = false;
});

/**
 * Phones have no arrow keys, and screen reader swipes don't send them, so earlier commands are
 * also offered as the input box's suggestions (a list under the box, or above the keyboard on iOS).
 */
function updateSuggestions(): void {
  suggestions.replaceChildren(
    ...recall.recent(20).map((c) => {
      const o = document.createElement("option");
      o.value = c;
      return o;
    }),
  );
}

/** Escape turns the built-in voice on or off, the same as typing voice on or voice off. */
function toggleVoice(): void {
  const v = settings.voice;
  if (v.enabled) {
    speech.sayOff(); // the voice's last words, before it is switched off
    v.enabled = false;
    saveSettings(settings);
    output.announce("Voice off. Press Escape to turn it on again.");
  } else if (!speech.available()) {
    output.announce("This browser has no built-in voice. Use your screen reader instead.");
  } else {
    speech.stop();
    v.enabled = true;
    saveSettings(settings);
    speech.prime(); // inside the key press, so iOS lets the page speak
    output.announce("Voice on. Press Escape to turn it off. If you also use a screen reader, you will hear answers twice.");
    speech.speak("Voice on.");
  }
}

/**
 * Screen readers don't reliably read a text box whose value is changed by script, so say the
 * recalled command through the live region (and the built-in voice, if it is on).
 */
function sayRecall(text: string): void {
  output.announce(text);
  speech.speak(text);
}

// Room links and browser Back only apply to room mode, which is hidden for now (the map opens on the grid).
window.addEventListener("popstate", () => {
  const hash = roomHashFromUrl();
  if (!engine || engine.mode !== "rooms" || !hash || engine.currentRoom?.hash === hash) return;
  const e = engine;
  busy = busy.then(async () => {
    const reply = await e.openRoomByHash(hash);
    if (reply) show(reply, true);
  });
});

async function start(): Promise<void> {
  input.focus();
  output.status("Loading the map data. The first visit downloads about 2 megabytes.", true);
  let lastPercent = -1;
  try {
    const store = await openRemoteStore({
      onProgress(loaded, total, cached) {
        if (cached) return;
        const percent = total ? Math.floor((loaded / total) * 100) : 0;
        if (percent !== lastPercent && percent % 5 === 0) {
          lastPercent = percent;
          output.status(`Downloading the map data: ${percent} percent.`, false);
        }
      },
    });
    const e = new Engine(store, settings, { speech, saveSettings });
    await e.init();
    engine = e;
    show(e.welcome()); // also draws the map picture, if it is on
    const hash = e.mode === "rooms" ? roomHashFromUrl() : null;
    if (hash) {
      const reply = await e.openRoomByHash(hash);
      if (reply) show(reply, true);
    }
  } catch (err) {
    output.status(
      `The map data could not be loaded: ${err instanceof Error ? err.message : String(err)} Check your connection and reload the page.`,
      true,
    );
  }
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => undefined);
}

void start();
