import * as React from "react";

export interface ComposerQuoteRef {
  id: string;
  text: string;
  kind: "reply" | "selection";
}

export interface InlineQuoteInputHandle {
  focus: () => void;
}

export interface InlineQuoteInputProps {
  value: string;
  references: ComposerQuoteRef[];
  placeholder?: string;
  ariaLabel: string;
  enterToSend?: boolean;
  className?: string;
  onChangeValue: (next: string) => void;
  onRemoveReference: (id: string) => void;
  onSyncReferences: (survivingIds: string[]) => void;
  onSubmit: () => void;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function formatInlineQuotePreview(text: string, maxChars = 20): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) {
    return `\u201C${normalized}\u201D`;
  }
  return `\u201C${normalized.slice(0, maxChars)}...`;
}

function createQuoteBubbleSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    "M12 3.75A8.25 8.25 0 1 1 12 20.25H5.75A2 2 0 0 1 3.75 18.25V12A8.25 8.25 0 0 1 12 3.75Z",
  );
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.75");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);

  for (const cx of ["8.7", "12", "15.3"]) {
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", cx);
    dot.setAttribute("cy", "12");
    dot.setAttribute("r", "1.05");
    dot.setAttribute("fill", "currentColor");
    svg.appendChild(dot);
  }

  return svg;
}

function createRemoveXSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "11");
  svg.setAttribute("height", "11");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.8");
  path.setAttribute("stroke-linecap", "round");
  svg.appendChild(path);

  return svg;
}

function createQuoteChipElement(ref: ComposerQuoteRef): HTMLSpanElement {
  const chip = document.createElement("span");
  chip.className = "karli-inline-quote-block";
  chip.setAttribute("contenteditable", "false");
  chip.setAttribute("data-quote-ref-id", ref.id);
  chip.title = ref.text;

  const iconWrap = document.createElement("span");
  iconWrap.className = "karli-inline-quote-icon";
  iconWrap.setAttribute("aria-hidden", "true");
  iconWrap.appendChild(createQuoteBubbleSvg());
  chip.appendChild(iconWrap);

  const label = document.createElement("span");
  label.className = "karli-inline-quote-text";
  label.textContent = formatInlineQuotePreview(ref.text);
  chip.appendChild(label);

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "karli-inline-quote-remove";
  removeBtn.setAttribute("data-remove-ref-id", ref.id);
  removeBtn.setAttribute("aria-label", "Remove quoted text");
  removeBtn.setAttribute("tabindex", "-1");
  removeBtn.appendChild(createRemoveXSvg());
  chip.appendChild(removeBtn);

  return chip;
}

function isEmptyLineBlock(node: Node | null): boolean {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as HTMLElement;
  if (el.tagName !== "DIV" && el.tagName !== "P") return false;
  return (
    el.childNodes.length === 1 &&
    el.firstChild?.nodeType === Node.ELEMENT_NODE &&
    (el.firstChild as HTMLElement).tagName === "BR"
  );
}

function extractEditorState(root: HTMLElement): {
  text: string;
  survivingIds: string[];
} {
  let out = "";
  const survivingIds: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.textContent ?? "").replace(/\u200B/g, "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const refId = el.getAttribute("data-quote-ref-id");
    if (refId) {
      survivingIds.push(refId);
      return;
    }
    if (el.tagName === "BR") {
      out += "\n";
      return;
    }
    const isBlock = el.tagName === "DIV" || el.tagName === "P";
    if (isBlock) {
      if (out.length > 0 && !out.endsWith("\n")) {
        out += "\n";
      }
      if (isEmptyLineBlock(el)) {
        if (isEmptyLineBlock(el.previousSibling)) {
          out += "\n";
        }
        return;
      }
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  for (const child of Array.from(root.childNodes)) {
    walk(child);
  }

  // Chromium leaves a trailing sentinel <br> when content is cleared
  if (out === "\n") {
    out = "";
  }

  return { text: out, survivingIds };
}

function placeCaretAtEnd(root: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  const last = root.lastChild;
  if (last && last.nodeType === Node.TEXT_NODE) {
    range.setStart(last, (last.textContent ?? "").length);
  } else {
    range.selectNodeContents(root);
    range.collapse(false);
  }
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function placeCaretAfterNode(node: Node): void {
  const sel = window.getSelection();
  if (!sel || !node.parentNode) return;
  const range = document.createRange();
  const next = node.nextSibling;
  if (next && next.nodeType === Node.TEXT_NODE) {
    const textLen = (next.textContent ?? "").length;
    range.setStart(next, textLen > 0 && next.textContent === "\u200B" ? 1 : 0);
  } else {
    range.setStartAfter(node);
  }
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function findQuoteChipBeforeCaret(root: HTMLElement): HTMLElement | null {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const { startContainer, startOffset } = range;

  if (!root.contains(startContainer)) return null;

  if (startContainer === root) {
    for (let i = startOffset - 1; i >= 0; i -= 1) {
      const child = root.childNodes[i]!;
      if (child.nodeType === Node.TEXT_NODE) {
        const cleaned = (child.textContent ?? "").replace(/\u200B/g, "");
        if (cleaned.length > 0) return null;
        continue;
      }
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        return el.hasAttribute("data-quote-ref-id") ? el : null;
      }
      return null;
    }
    return null;
  }

  if (startContainer.nodeType === Node.TEXT_NODE) {
    const before = (startContainer.textContent ?? "").slice(0, startOffset);
    if (before.replace(/\u200B/g, "").length > 0) {
      return null;
    }
    let prev: Node | null = startContainer.previousSibling;
    while (prev) {
      if (prev.nodeType === Node.TEXT_NODE) {
        const cleaned = (prev.textContent ?? "").replace(/\u200B/g, "");
        if (cleaned.length > 0) return null;
        prev = prev.previousSibling;
        continue;
      }
      if (prev.nodeType === Node.ELEMENT_NODE) {
        const el = prev as HTMLElement;
        return el.hasAttribute("data-quote-ref-id") ? el : null;
      }
      return null;
    }
  }

  return null;
}

export const InlineQuoteInput = React.forwardRef<
  InlineQuoteInputHandle,
  InlineQuoteInputProps
>(function InlineQuoteInput(
  {
    value,
    references,
    placeholder = "Message Karli",
    ariaLabel,
    enterToSend = true,
    className,
    onChangeValue,
    onRemoveReference,
    onSyncReferences,
    onSubmit,
  },
  forwardedRef,
) {
  const editorRef = React.useRef<HTMLDivElement>(null);
  const lastEmittedValueRef = React.useRef<string>(value);
  const latestRefsRef = React.useRef<ComposerQuoteRef[]>(references);
  latestRefsRef.current = references;

  React.useImperativeHandle(
    forwardedRef,
    () => ({
      focus: () => {
        const el = editorRef.current;
        if (!el) return;
        el.focus();
        placeCaretAtEnd(el);
      },
    }),
    [],
  );

  // Sync external `references` additions & removals into the contentEditable DOM
  React.useEffect(() => {
    const root = editorRef.current;
    if (!root) return;

    const targetIds = new Set(references.map((r) => r.id));
    const existingChips = new Map<string, HTMLElement>();

    for (const chip of Array.from(
      root.querySelectorAll<HTMLElement>("[data-quote-ref-id]"),
    )) {
      const id = chip.getAttribute("data-quote-ref-id");
      if (!id) continue;
      if (!targetIds.has(id)) {
        const next = chip.nextSibling;
        chip.remove();
        if (next && next.nodeType === Node.TEXT_NODE && next.textContent === "\u200B") {
          next.parentNode?.removeChild(next);
        }
      } else {
        existingChips.set(id, chip);
      }
    }

    let appendedChip: HTMLElement | null = null;
    for (const ref of references) {
      if (existingChips.has(ref.id)) continue;

      // Remove lone Chromium trailing <br> if editor has no text yet
      if (
        root.childNodes.length === 1 &&
        root.firstChild?.nodeType === Node.ELEMENT_NODE &&
        (root.firstChild as HTMLElement).tagName === "BR"
      ) {
        root.firstChild.remove();
      }

      const chip = createQuoteChipElement(ref);
      root.appendChild(chip);

      // Keep a zero-width space text node after the non-editable chip so the
      // caret is immediately visible and typing flows right after the block.
      const spacer = document.createTextNode("\u200B");
      root.appendChild(spacer);
      appendedChip = chip;
    }

    if (appendedChip) {
      root.focus();
      placeCaretAfterNode(appendedChip);
    }
  }, [references]);

  // Sync external value clears (e.g., after sending a message)
  React.useEffect(() => {
    const root = editorRef.current;
    if (!root) return;
    if (value === lastEmittedValueRef.current) return;

    if (value === "" && references.length === 0) {
      while (root.firstChild) {
        root.removeChild(root.firstChild);
      }
      lastEmittedValueRef.current = "";
      return;
    }

    // If value was cleared externally while refs remain, clear non-chip nodes
    if (value === "") {
      for (const child of Array.from(root.childNodes)) {
        if (
          child.nodeType === Node.ELEMENT_NODE &&
          (child as HTMLElement).hasAttribute("data-quote-ref-id")
        ) {
          continue;
        }
        child.parentNode?.removeChild(child);
      }
      if (root.lastChild) {
        root.appendChild(document.createTextNode("\u200B"));
      }
      lastEmittedValueRef.current = "";
    }
  }, [value, references.length]);

  const handleInput = React.useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const { text, survivingIds } = extractEditorState(root);

    if (text !== lastEmittedValueRef.current) {
      lastEmittedValueRef.current = text;
      onChangeValue(text);
    }

    const currentIds = latestRefsRef.current.map((r) => r.id);
    const sameIds =
      survivingIds.length === currentIds.length &&
      survivingIds.every((id, idx) => id === currentIds[idx]);
    if (!sameIds) {
      onSyncReferences(survivingIds);
    }
  }, [onChangeValue, onSyncReferences]);

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.nativeEvent.isComposing) return;

      if (event.key === "Enter" && enterToSend && !event.shiftKey) {
        event.preventDefault();
        onSubmit();
        return;
      }

      if (event.key === "Backspace") {
        const root = editorRef.current;
        if (!root) return;
        const chipBefore = findQuoteChipBeforeCaret(root);
        if (chipBefore) {
          event.preventDefault();
          const refId = chipBefore.getAttribute("data-quote-ref-id");
          const next = chipBefore.nextSibling;
          chipBefore.remove();
          if (
            next &&
            next.nodeType === Node.TEXT_NODE &&
            next.textContent === "\u200B"
          ) {
            next.parentNode?.removeChild(next);
          }
          if (refId) {
            onRemoveReference(refId);
          }
          handleInput();
        }
      }
    },
    [enterToSend, onSubmit, onRemoveReference, handleInput],
  );

  const handlePaste = React.useCallback(
    (event: React.ClipboardEvent<HTMLDivElement>) => {
      event.preventDefault();
      const plain = event.clipboardData.getData("text/plain");
      if (!plain) return;
      document.execCommand("insertText", false, plain);
      handleInput();
    },
    [handleInput],
  );

  const handleMouseDown = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const removeBtn = target.closest<HTMLElement>("[data-remove-ref-id]");
      if (removeBtn) {
        event.preventDefault();
        event.stopPropagation();
        const refId = removeBtn.getAttribute("data-remove-ref-id");
        if (refId) {
          onRemoveReference(refId);
          setTimeout(() => editorRef.current?.focus(), 0);
        }
        return;
      }

      const chip = target.closest<HTMLElement>("[data-quote-ref-id]");
      if (chip) {
        event.preventDefault();
        editorRef.current?.focus();
        placeCaretAfterNode(chip);
      }
    },
    [onRemoveReference],
  );

  const isEmpty = value.length === 0 && references.length === 0;

  return (
    <div
      ref={editorRef}
      role="textbox"
      aria-multiline="true"
      aria-label={ariaLabel}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-empty={isEmpty ? "true" : "false"}
      data-has-refs={references.length > 0 ? "true" : "false"}
      data-placeholder={placeholder}
      className={
        className ? `karli-inline-editor ${className}` : "karli-inline-editor"
      }
      onInput={handleInput}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      onMouseDown={handleMouseDown}
    />
  );
});
