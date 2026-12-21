import { mergeMetadata, sameRecord } from "./merge.js";
import { collab, receiveTransaction, sendableSteps } from "prosemirror-collab";
import { Step } from "@tiptap/pm/transform";
import { EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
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
                // An absolutely positioned child inserts a newline into
                // innerText at the cursor. Keep the name purely decorative.
                span.dataset.peer = peer.name;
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
// ProseMirror first undoes the pending steps in reverse order, then applies
// peers' steps and replays each local step. Mirror pairs identify which
// replacements survived and what they would remove from the remote draft.
function preservesEdits(transaction, pending, remoteCount) {
  if (!pending || !remoteCount) return true;
  for (let undo = 0; undo < pending; undo++) {
    const replay = transaction.mapping.getMirror(undo);
    if (replay == null) return false;
    const original = transaction.steps[undo].invert(transaction.docs[undo]);
    const mapped = transaction.steps[replay];
    if (
      original.from < original.to &&
      (original.slice || original.gapFrom != null)
    ) {
      const removed = transaction.docs[undo + 1].slice(
        original.from,
        original.to,
      );
      const replacement = transaction.docs[replay].slice(
        mapped.from,
        mapped.to,
      );
      if (!removed.eq(replacement)) return false;
    }
  }
  return true;
}
// A checkpoint has no step maps. Only transfer local edits when the same
// top-level text blocks still exist, in order, and each changed on one side.
// Recreate pending steps against the server document so subsequent peers
// receive the local edits without replaying the server's previous changes.
function checkpointState(state, base, remote) {
  const local = state.doc;
  const next = EditorState.create({ doc: remote, plugins: state.plugins });
  if (local.eq(base)) return next;
  if (base.childCount !== local.childCount || base.childCount !== remote.childCount)
    return null;
  const edits = [];
  let offset = 0;
  for (let i = 0; i < base.childCount; i++) {
    const before = base.child(i), ours = local.child(i), theirs = remote.child(i);
    const changedHere = !before.eq(ours);
    const changedThere = !before.eq(theirs);
    if (changedHere && changedThere) return null;
    if (changedHere || changedThere) {
      if (!before.isTextblock || !before.sameMarkup(ours) || !before.sameMarkup(theirs))
        return null;
      if (changedHere) edits.push({offset, end:offset + theirs.nodeSize, ours});
    }
    offset += theirs.nodeSize;
  }
  if (!edits.length || edits.length > 3000) return null;
  const tr = next.tr;
  for (const {offset, end, ours} of edits.reverse()) tr.replaceWith(offset, end, ours);
  tr.doc.check();
  const result = next.apply(tr);
  const pending = sendableSteps(result);
  if (!result.doc.eq(tr.doc) || pending?.steps.length !== edits.length ||
      JSON.stringify(pending.steps).length > 4500000) return null;
  return result;
}

export function connect(
  ed,
  file,
  address,
  snapshot,
  meta,
  readCheckpoint,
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
    confirmed = ed.state.doc,
    running,
    uncertain,
    reconnecting = false,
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
    window.removeEventListener("online", resume);
    document.removeEventListener("visibilitychange", visible);
    // Tiptap appends a suffix to string names. Supply the actual keys so a
    // revoked or rotated session cannot leave stale cursors or collab state.
    ed.unregisterPlugin([plugin.spec.key, key]);
    label.remove();
    onClose(reason);
  }
  const different = (x, y) => !sameRecord(x, y);
  async function exchange() {
    for (let tries = 0; tries < 8 && !closed; tries++) {
      const local = sendableSteps(ed.state),
        published = ed.state.doc,
        captured = meta();
      // A lost response may hide a committed write. Poll the revision before
      // trying to publish more work, including title-only edits with no steps.
      // Probe after a failed poll before sending changes. A known outage
      // must not turn a local edit into a write with unknown delivery.
      const publish =
        !reconnecting && !uncertain && (local || different(captured, base));
      if (publish)
        uncertain = {
          doc: published,
          meta: captured,
          count: local?.steps.length || 0,
        };
      reconnecting = true;
      const data = await api("sync", {
        ...address(),
        revision: file.revision,
        catchUp: true,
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
      reconnecting = false;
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
        confirmed = published;
        base = captured;
      } else if (typeof data.checkpoint === "string") {
        // Re-read local state after the round trip. In particular, a tab can
        // start typing while a read-only poll is waiting for its response.
        if (ed.view.composing || (uncertain && !publish)) {
          stop(
            "History moved past this tab. Keep a private copy before reopening.",
          );
          return;
        }
        const remote = { ...data.meta, title: data.title };
        try {
          const merged = mergeMetadata(base, meta(), remote);
          const next = readCheckpoint(data.checkpoint);
          next.check();
          if (!next.eq(confirmed)) {
            const state = checkpointState(ed.state, confirmed, next);
            if (!state) {
              stop(
                "Both drafts changed while disconnected. Your draft is preserved here.",
              );
              return;
            }
            // The fresh undo stack contains only recovered local changes.
            onRemote(() => ed.view.updateState(state));
            lastPeers = "";
          }
          // If the server document still equals our confirmed ancestor, its
          // intervening changes are metadata-only. Keep unconfirmed steps.
          setMeta(structuredClone(merged));
          confirmed = next;
          base = { ...base, ...remote };
        } catch {
          stop("Could not reconcile the latest version. Keep a private copy.");
          return;
        }
      } else if (data.batches) {
        const remote = { ...data.meta, title: data.title };
        const first = data.batches[0];
        const ours = first?.client === client;
        // At most one publication from this tab can be in flight at a revision.
        if (
          (ours && (!uncertain || uncertain.count !== first.steps.length)) ||
          data.batches.slice(1).some((batch) => batch.client === client)
        ) {
          stop("The server could not confirm your edits. Keep a private copy.");
          return;
        }
        const ancestor = ours ? uncertain.meta : base;
        let merged;
        try {
          merged = mergeMetadata(ancestor, meta(), remote);
        } catch (error) {
          stop(
            "Concurrent change to " + error.message + ". Review both versions.",
          );
          return;
        }
        try {
          const steps = [],
            ids = [];
          for (const batch of data.batches)
            for (const delta of batch.steps) {
              steps.push(Step.fromJSON(ed.schema, delta));
              ids.push(batch.client);
            }
          if (steps.length) {
            const state = ed.state;
            const pending = sendableSteps(state)?.steps.length || 0;
            const expected = pending - (ours ? first.steps.length : 0);
            const transaction = receiveTransaction(state, steps, ids);
            if (
              expected < 0 ||
              !preservesEdits(
                transaction,
                expected,
                steps.length - (ours ? first.steps.length : 0),
              )
            ) {
              stop(
                "You and a collaborator changed the same passage. Your draft is preserved here.",
              );
              return;
            }
            // Undo pending changes, apply peer steps, then reapply local
            // steps. Retain the immutable document just before that last phase.
            const reapplied =
              expected && steps.length > (ours ? first.steps.length : 0)
                ? expected
                : 0;
            const ancestorDoc = reapplied
              ? transaction.docs[transaction.steps.length - reapplied]
              : ours && steps.length === first.steps.length
                ? uncertain.doc
                : transaction.doc;
            onRemote(() => ed.view.dispatch(transaction));
            confirmed = ancestorDoc;
          }
        } catch {
          stop(
            "Could not safely merge this edit. Keep a private copy and reopen.",
          );
          return;
        }
        setMeta(structuredClone(merged));
        base = { ...ancestor, ...remote };
      }
      uncertain = null;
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
  function resume() {
    if (!closed && !running)
      sync().catch(() => {
        if (!closed) onStatus(false);
      });
  }
  function visible() {
    if (!document.hidden) resume();
  }
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", visible);
  const timer = setInterval(() => {
    if (!document.hidden) resume();
  }, 750);
  label.textContent = "Connecting…";
  return { stop, sync };
}
