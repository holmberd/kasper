/** Optional built-in voice (Web Speech API), for players who don't use a screen reader. */
import type { Settings, SpeechControl } from "../commands/engine";

export class Speech implements SpeechControl {
  private readonly synth: SpeechSynthesis | null =
    typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

  private primed = false;
  /** True when the browser refused to speak because the user had not pressed a key or tapped yet. */
  blocked = false;

  constructor(private readonly settings: Settings) {}

  available(): boolean {
    return this.synth !== null;
  }

  private allVoices(): SpeechSynthesisVoice[] {
    if (!this.synth) return [];
    return [...this.synth.getVoices()].sort((a, b) => {
      const ea = a.lang.toLowerCase().startsWith("en") ? 0 : 1;
      const eb = b.lang.toLowerCase().startsWith("en") ? 0 : 1;
      return ea - eb || a.name.localeCompare(b.name);
    });
  }

  voices(): string[] {
    return this.allVoices().map((v) => v.name);
  }

  /**
   * iOS Safari only lets a page speak after a user action. Call this synchronously inside the
   * submit handler for "voice on", so later answers can be spoken.
   */
  prime(): void {
    if (!this.synth || this.primed) return;
    this.primed = true;
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    this.synth.speak(u);
  }

  stop(): void {
    this.synth?.cancel();
  }

  /** Say "Voice off." as the voice's last words, interrupting anything it was saying. */
  sayOff(): void {
    if (this.settings.voice.enabled) this.speak("Voice off.", true);
  }

  speak(text: string, evenIfOff = false): void {
    const synth = this.synth;
    const v = this.settings.voice;
    if (!synth || (!v.enabled && !evenIfOff)) return;
    synth.cancel();
    const voice = v.name ? this.allVoices().find((x) => x.name === v.name) : undefined;
    // Speak line by line, and split long lines at sentence ends: Chrome cuts off long utterances.
    const chunks = text
      .split(/\n+/)
      .flatMap((line) => line.split(/(?<=[.!?;:])\s+(?=\S)/))
      .map((c) => c.trim())
      .filter(Boolean);
    for (const chunk of chunks) {
      const u = new SpeechSynthesisUtterance(chunk);
      u.rate = v.rate;
      u.lang = voice?.lang ?? "en";
      if (voice) u.voice = voice;
      u.onerror = (e) => {
        if (e.error === "not-allowed") this.blocked = true;
      };
      synth.speak(u);
    }
  }
}
