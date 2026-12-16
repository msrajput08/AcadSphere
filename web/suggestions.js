import { TextSelection } from "@tiptap/pm/state";
import { toast } from "./ui.js";

// Keep each run atomic so collaborators and Office exports see the same
// old/new pair. Only extend a run created in this view at the current caret.
export function suggestions() {
  let active = false,
    previous;
  const warn = (message) => {
    toast(message);
    return true;
  };
  const adjacent = (node, pos) =>
    previous?.node === node && previous?.pos === pos;
  function suggest(view, from, to, replacement, remove = 0) {
    if (!active || !view.editable) return false;
    const { state } = view;
    const start = state.doc.resolve(from),
      end = state.doc.resolve(to);
    if (
      !start.sameParent(end) ||
      !start.parent.isTextblock ||
      start.parent.type.spec.code ||
      /[\r\n]/.test(replacement)
    )
      return warn("Suggest text in one paragraph at a time.");
    let before = state.doc.textBetween(from, to);
    if (before.length !== to - from)
      return warn("Review existing fields separately.");
    const last = start.nodeBefore;
    const extending =
      from === to &&
      last?.attrs.academic === "revision" &&
      adjacent(last, from - last.nodeSize) &&
      remove !== 1;
    const marks = extending ? last.marks : start.marks();
    if (extending) {
      before = last.attrs.target;
      const prior = last.attrs.note;
      from -= last.nodeSize;
      if (remove < 0 && prior) {
        const segments = Array.from(
          new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
            prior,
          ),
        );
        replacement = prior.slice(0, segments.at(-1).index);
        remove = 0;
      } else if (!remove) replacement = prior + replacement;
    }
    if (remove && (from === to || extending)) {
      const caret = state.doc.resolve(remove < 0 ? from : to);
      const node = remove < 0 ? caret.nodeBefore : caret.nodeAfter;
      if (!node?.isText)
        return warn(
          "Select text in this paragraph or review the adjacent suggestion.",
        );
      const pieces = new Intl.Segmenter(undefined, {
        granularity: "grapheme",
      }).segment(node.text);
      const part = pieces.containing(
        remove < 0 ? node.text.length - 1 : 0,
      ).segment;
      if (remove < 0) {
        from -= part.length;
        before = part + before;
      } else {
        to += part.length;
        before += part;
      }
    }
    if (Math.max(before.length, replacement.length) > 1500)
      return warn("Keep each suggestion under 1,501 characters.");
    if (before && state.doc.rangeHasMark(from, to, state.schema.marks.link))
      return warn("Edit the hyperlink separately.");
    let mixed = false;
    state.doc.nodesBetween(from, to, (n) => {
      if (
        n.isText &&
        (n.marks.length !== marks.length ||
          n.marks.some((m, i) => !m.eq(marks[i])))
      )
        mixed = true;
    });
    if (mixed) return warn("Select one formatting style at a time.");
    const tr = state.tr;
    let cursor = from;
    if (before === replacement) {
      if (before) tr.replaceWith(from, to, state.schema.text(before, marks));
      else tr.delete(from, to);
      previous = null;
      cursor += before.length;
    } else {
      const label = before
        ? before + " → " + (replacement || "[delete]")
        : "＋ " + replacement;
      const node = state.schema.nodes.academic.create(
        { academic: "revision", label, target: before, note: replacement },
        null,
        marks,
      );
      tr.replaceWith(from, to, node);
      cursor += node.nodeSize;
      previous = { node: tr.doc.nodeAt(from), pos: from };
    }
    view.dispatch(
      tr.setSelection(TextSelection.create(tr.doc, cursor)).scrollIntoView(),
    );
    return true;
  }
  function change(view, text, direction = 0) {
    const { from, to } = view.state.selection;
    return suggest(view, from, to, text, direction);
  }
  return {
    props: {
      handleTextInput: (view, from, to, text) => suggest(view, from, to, text),
      handleKeyDown(view, ev) {
        if (!active || !view.editable) return false;
        if (ev.key === "Enter")
          return warn("Switch to editing mode to split a paragraph.");
        if (ev.key !== "Backspace" && ev.key !== "Delete") return false;
        if (ev.ctrlKey || ev.metaKey || ev.altKey)
          return warn("Select the words to remove first.");
        return change(view, "", ev.key === "Backspace" ? -1 : 1);
      },
      handlePaste(view, ev) {
        if (!active || !view.editable) return false;
        const text = ev.clipboardData?.getData("text/plain");
        return text
          ? change(view, text)
          : warn("Only plain text can be suggested.");
      },
      handleDOMEvents: {
        beforeinput(view, ev) {
          if (!active || !view.editable || !ev.cancelable) return false;
          if (ev.inputType === "insertText" && ev.data) {
            ev.preventDefault();
            return change(view, ev.data);
          }
          if (
            ["deleteContentBackward", "deleteContentForward"].includes(
              ev.inputType,
            )
          ) {
            ev.preventDefault();
            return change(
              view,
              "",
              ev.inputType === "deleteContentBackward" ? -1 : 1,
            );
          }
          if (
            /^(insertParagraph|insertLineBreak|deleteByCut|deleteByDrag|insertFromDrop)/.test(
              ev.inputType,
            )
          ) {
            ev.preventDefault();
            return warn(
              "Use single-paragraph suggestions or switch off text tracking.",
            );
          }
          return false;
        },
        cut(view, ev) {
          if (!active) return false;
          ev.preventDefault();
          return warn("Use Backspace to suggest a deletion.");
        },
        drop(view, ev) {
          if (!active) return false;
          ev.preventDefault();
          return warn("Switch off text tracking to move content.");
        },
      },
    },
    toggle(button, editor) {
      if (!editor.isEditable) return;
      previous = null;
      active = !active;
      button.setAttribute("aria-pressed", String(active));
      button.classList.toggle("active", active);
      button.textContent = active ? "Suggesting text" : "Track text";
      document.querySelector("#suggestHelp").hidden = !active;
      editor.commands.focus();
    },
  };
}
