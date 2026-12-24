/** The loading screen. Its markup and styles are in index.html, so it shows before this file has arrived. */
const page = window as unknown as { opening(share: number, text?: string, secs?: number): void; openingMoved?: boolean }

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** Resolves once the browser has drawn, or soon after if the tab is in the background and it never will. */
const painted = () => Promise.race([new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r))), wait(120)])

export const opening = {
  /**
   * Lets out line to `share` of the way (0 to 1) and says what is being done, then lets that be seen before the work starts.
   * The browser keeps the line moving by itself, so `secs` is about how long the work takes.
   */
  async step(share: number, text?: string, secs = 0.5) { page.openingMoved = true; page.opening(share, text, secs); await painted() },
  /** Waits for `job`, but not for ever: whatever it was bringing can arrive during play. */
  async upTo(ms: number, job: Promise<unknown>) { await Promise.race([job, wait(ms)]) },
  async done() {
    const o = document.getElementById('opening')
    page.opening(1); await wait(350)
    o?.classList.add('gone'); setTimeout(() => o?.remove(), 700)
  },
  fail(text: string) { page.openingMoved = true; page.opening(0, text) },
}
