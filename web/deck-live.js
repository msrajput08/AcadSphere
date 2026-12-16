import { identifySlides, mergeDeck } from "./deck.js";
import { sameRecord } from "./merge.js";
import { $, api } from "./ui.js";

// A revision check and an atomic whole-deck write share the same server lock.
// Only a stale peer needs the latest snapshot. Idle polls exchange presence.
export function connectDeck({
  file,
  address,
  read,
  install,
  position,
  dirty,
  onClose,
  onStatus,
}) {
  const client = crypto.randomUUID();
  const label = document.createElement("small");
  label.id = "livePeers";
  label.setAttribute("role", "status");
  label.textContent = "Connecting…";
  $("#saved").after(label);
  let base = read(),
    pending,
    uncertain,
    closed = false;
  function stop(reason) {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    window.removeEventListener("online", resume);
    label.remove();
    onClose(reason);
  }
  async function exchange() {
    for (let attempt = 0; attempt < 6 && !closed; attempt++) {
      if (!navigator.onLine) {
        onStatus(false);
        return;
      }
      const current = dirty() && !uncertain ? read() : null;
      // The previous request can have committed while the tab was losing
      // connectivity. Check the server revision before publishing again.
      const local = current && !sameRecord(current, base) ? current : null;
      if (local) uncertain = local;
      const data = await api("sync", {
        ...address(),
        client,
        presentation: true,
        revision: file.revision,
        offset: position(),
        ...(local
          ? {
              title: local.title,
              body: {
                html: local.slides[0].html,
                slides: local.slides,
                layout: local.layout,
                refs: local.refs,
                rules: local.rules,
              },
            }
          : {}),
      });
      if (closed) return;
      if (data.closed)
        return stop("Sharing ended. Keep a private copy of unsynced slides.");
      const names = data.peers
        .map((p) => p.name + " · slide " + (p.pos + 1))
        .join(", ");
      const message = names ? "Editing with " + names : "Live editing";
      if (label.textContent !== message) label.textContent = message;
      if (data.accepted) base = local;
      else if (data.deck) {
        try {
          const remote = {
            title: data.title,
            layout: data.deck.layout ?? base.layout,
            refs: data.deck.refs ?? [],
            rules: data.deck.rules ?? {},
            slides: identifySlides(data.deck.slides),
          };
          // Re-read after the request. Keystrokes typed during network latency
          // are newer than the submitted snapshot and must stay in the merge.
          const merged = dirty()
            ? mergeDeck(
                data.confirmed && uncertain ? uncertain : base,
                read(),
                remote,
              )
            : remote;
          // The editor writes directly into its slide array on each keystroke
          // and reorder. A shared reference here lets a local edit mutate its
          // own confirmed ancestor, so the next poll can falsely mark it saved.
          install(structuredClone(merged));
          base = remote;
        } catch {
          return stop(
            "Concurrent changes to the same slide or order. Save your draft and compare both versions.",
          );
        }
      }
      uncertain = null;
      file.revision = data.revision;
      if (!dirty() || sameRecord(read(), base)) {
        onStatus(true);
        return;
      }
    }
  }
  function sync() {
    if (!pending && !closed)
      pending = exchange().finally(() => {
        pending = null;
      });
    return pending;
  }
  function resume() {
    if (!pending && !closed)
      sync().catch(() => {
        if (!closed) onStatus(false);
      });
  }
  window.addEventListener("online", resume);
  const timer = setInterval(() => {
    if (!document.hidden || dirty()) resume();
  }, 1000);
  return { stop, sync };
}
