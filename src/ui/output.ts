/** Writes answers to the page as plain text and announces them to screen readers. */
import { replyText, type Reply } from "../commands/engine";

export class Output {
  private announceTimer = 0;

  constructor(
    private readonly latest: HTMLElement,
    private readonly announcer: HTMLElement,
  ) {}

  /** Replace the answer above the input box with a new one and announce it. Earlier answers are not kept on the page. */
  show(reply: Reply): void {
    this.latest.replaceChildren(this.render(reply));
    // Show a long answer from its start; the input box stays at the bottom of the screen.
    window.scrollTo(0, 0);
    this.announce(replyText(reply));
  }

  /** Replace the answer with a status message (used while loading). */
  status(text: string, announce: boolean): void {
    const p = document.createElement("p");
    p.textContent = text;
    this.latest.replaceChildren(p);
    if (announce) this.announce(text);
  }

  /** Clear and refill the live region, so repeated identical text is still announced. */
  announce(text: string): void {
    window.clearTimeout(this.announceTimer);
    this.announcer.textContent = "";
    this.announceTimer = window.setTimeout(() => {
      this.announcer.textContent = text;
    }, 80);
  }

  private render(reply: Reply): HTMLElement {
    const article = document.createElement("article");
    const h2 = document.createElement("h2");
    if (reply.typed && reply.heading) {
      const prompt = document.createElement("span");
      prompt.setAttribute("aria-hidden", "true");
      prompt.textContent = "> ";
      h2.append(prompt, reply.heading);
    } else {
      h2.textContent = reply.heading || "Empty command";
    }
    article.append(h2);
    for (const block of reply.blocks) {
      if (block.kind === "p") {
        const p = document.createElement("p");
        p.textContent = block.text;
        article.append(p);
      } else {
        const ul = document.createElement("ul");
        for (const item of block.items) {
          const li = document.createElement("li");
          li.textContent = item;
          ul.append(li);
        }
        article.append(ul);
      }
    }
    return article;
  }
}
