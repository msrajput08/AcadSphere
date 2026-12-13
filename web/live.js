import { collab, receiveTransaction, sendableSteps } from "prosemirror-collab";
import { Step } from "@tiptap/pm/transform";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { api, $ } from "./ui.js";
const key = new PluginKey("peerCursors");
function cursors() {
  return new Plugin({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, old) {
        const peers = tr.getMeta(key);
        if (!peers) return old.map(tr.mapping, tr.doc);
        return DecorationSet.create(
          tr.doc,
          peers.map((peer) =>
            Decoration.widget(
              Math.min(tr.doc.content.size, Math.max(peer.pos, 0)),
              () => {
                const span = document.createElement("span");
                span.className = "peerCaret";
                span.setAttribute("aria-hidden", "true");
                const name = document.createElement("span");
                name.dataset.peer = peer.name;
                span.append(name);
                return span;
              },
              { key: peer.key, side: -1 },
            ),
          ),
        );
      },
    },
    props: { decorations: (s) => key.getState(s) },
  });
}
export function connect(
  ed,
  file,
  address,
  snapshot,
  meta,
  setMeta,
  onRemote,
  onClose,
  onStatus,
) {
  const client = crypto.randomUUID(),
    plugin = collab({ clientID: client }),
    presence = cursors();
  ed.registerPlugin(plugin);
  ed.registerPlugin(presence);
  let base = meta(),
    running,
    closed = false,
    lastPeers = "";
  const label = document.createElement("small");
  label.id = "livePeers";
  label.setAttribute("role", "status");
  $("#saved").after(label);
  function stop(reason) {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    ed.unregisterPlugin(plugin.key);
    ed.unregisterPlugin(presence.key);
    label.remove();
    onClose(reason);
  }
  const different = (x, y) => JSON.stringify(x) !== JSON.stringify(y);
  async function exchange() {
    for (let tries = 0; tries < 8 && !closed; tries++) {
      const local = sendableSteps(ed.state),
        captured = meta();
      const publish = local || different(captured, base);
      const data = await api("sync", {
        ...address(),
        revision: file.revision,
        client,
        offset: ed.state.selection.head,
        ...(publish
          ? {
              steps: local?.steps.map((s) => s.toJSON()) || [],
              title: captured.title,
              body: snapshot(),
            }
          : {}),
      });
      if (closed) return;
      if (data.closed) {
        stop(
          "Editing permission changed. Download unsaved work before leaving.",
        );
        return;
      }
      if (data.expired) {
        stop(
          "History moved past this tab. Save a copy and reopen the shared document.",
        );
        return;
      }
      if (data.accepted) {
        if (local)
          ed.view.dispatch(
            receiveTransaction(
              ed.state,
              local.steps,
              local.steps.map(() => client),
            ),
          );
        base = captured;
      } else if (data.batches) {
        const now = meta(),
          remote = { ...data.meta, title: data.title },
          merged = { ...now };
        for (const name of Object.keys(remote)) {
          if (!different(base[name], now[name])) merged[name] = remote[name];
          else if (
            different(base[name], remote[name]) &&
            different(remote[name], now[name])
          ) {
            stop(
              "Concurrent change to " +
                name +
                ". Make a copy and review both versions.",
            );
            return;
          }
        }
        const steps = [],
          ids = [];
        for (const b of data.batches)
          for (const delta of b.steps) {
            steps.push(Step.fromJSON(ed.schema, delta));
            ids.push(b.client);
          }
        const pending = sendableSteps(ed.state)?.steps.length || 0;
        try {
          if (steps.length)
            onRemote(() =>
              ed.view.dispatch(receiveTransaction(ed.state, steps, ids)),
            );
        } catch {
          stop("Could not safely merge this edit. Download a copy and reopen.");
          return;
        }
        setMeta(merged);
        base = { ...base, ...remote };
        if (
          pending &&
          pending > (sendableSteps(ed.state)?.steps.length || 0) &&
          !ids.includes(client)
        ) {
          stop(
            "A concurrent deletion affected your changes. Review history before continuing.",
          );
          return;
        }
      }
      file.revision = data.revision;
      if (different(lastPeers, data.peers)) {
        ed.view.dispatch(
          ed.state.tr.setMeta(key, data.peers).setMeta("addToHistory", false),
        );
        label.textContent = data.peers.length
          ? "Editing with " + data.peers.map((p) => p.name).join(", ")
          : "Live editing";
        lastPeers = data.peers;
      }
      if (!sendableSteps(ed.state) && !different(meta(), base)) {
        onStatus(true);
        return;
      }
    }
  }
  async function sync() {
    if (running) await running;
    if (closed || running) return;
    running = exchange();
    try {
      await running;
    } finally {
      running = null;
    }
  }
  const timer = setInterval(() => {
    if (!running && !document.hidden) sync().catch(() => onStatus(false));
  }, 750);
  label.textContent = "Connecting…";
  return { stop, sync };
}
