import { observeResize } from "~/lib/observeResize";
import { turnInSteps } from "~/lib/visibleAnimation";
import "./ComposerActivityPill.css";

const spin = (element: HTMLElement | null) => turnInSteps(element, 36);

/** The pill's working spinner. Shared with the window-wide voice indicator, which draws the same pill. */
export function ActivitySpinner() {
  return (
    <span ref={spin} aria-hidden data-activity="spark">
      {Array.from({ length: 10 }, (_, i) => (
        <i key={i} style={{ transform: `rotate(${i * 36}deg)`, opacity: 0.22 + i * 0.086 }} />
      ))}
    </span>
  );
}

// Measure the natural content, never the animated frame. Its bottom stays pinned to the composer.
export function measurePill(content: HTMLDivElement | null) {
  const frame = content?.parentElement;
  if (!content || !frame) return;
  const stack = frame.closest<HTMLElement>("[data-chat-composer-stack]");
  let lastFace: string | null = null;
  const measure = () => {
    // A glide costs a layout per frame and an agent keeps naming new steps, so the pill fits a new
    // step name at once. It still glides when it opens, closes, or gains the arrow.
    const face = content.querySelector('[data-activity="step"]')
      ? `step${content.querySelector("[data-paired]") ? " paired" : ""}`
      : null;
    frame.style.setProperty(
      "--pill-width-move",
      face !== null && face === lastFace ? "0s" : "var(--pill-move)",
    );
    lastFace = face;
    frame.style.width = content.offsetWidth + "px";
    frame.style.height = content.offsetHeight + "px";
    // The new-thread heading already leaves space for the summary. Move it by just the list height.
    const headline = stack?.querySelector<HTMLElement>("[data-draft-headline]");
    if (headline) {
      const stash = content.querySelector<HTMLElement>("[data-composer-stash-drawer]");
      headline.style.setProperty("--stash-height", (stash?.offsetHeight ?? 0) + "px");
    }
  };
  measure();
  return observeResize(content, measure);
}
