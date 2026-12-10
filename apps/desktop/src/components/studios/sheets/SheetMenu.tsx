import * as React from "react";
import { createPortal } from "react-dom";
import { CaretRight, Check } from "@phosphor-icons/react";

export type MenuItem =
  | { kind?: "item"; label: string; onSelect: () => void; shortcut?: string; danger?: boolean; checked?: boolean; icon?: React.ReactNode; disabled?: boolean }
  | { kind: "submenu"; label: string; items: MenuItem[]; icon?: React.ReactNode }
  | { kind: "separator" }
  | { kind: "label"; label: string }
  | { kind: "custom"; render: () => React.ReactNode };

export interface MenuProps {
  items: MenuItem[];
  /** Viewport point or anchor box to open beside. */
  at: { x: number; y: number } | DOMRect;
  onClose: () => void;
  minWidth?: number;
  /** For nested menus: open to the side of this box. */
  side?: boolean;
  ariaLabel?: string;
}

function place(at: MenuProps["at"], w: number, h: number, side: boolean): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if ("width" in at) {
    let left = side ? at.right + 2 : at.left;
    let top = side ? at.top - 4 : at.bottom + 4;
    if (left + w > vw - 8) left = side ? at.left - w - 2 : Math.max(8, vw - w - 8);
    if (top + h > vh - 8) top = side ? Math.max(8, vh - h - 8) : Math.max(8, at.top - h - 4);
    return { left, top };
  }
  return { left: Math.max(8, Math.min(at.x, vw - w - 8)), top: Math.max(8, Math.min(at.y, vh - h - 8)) };
}

/** A popover menu (cells, headers, tabs, view): 32px rows, shortcuts on the right, submenus. */
export function Menu({ items, at, onClose, minWidth = 224, side = false, ariaLabel }: MenuProps): React.ReactElement {
  const ref = React.useRef<HTMLDivElement>(null);
  const [pos, setPos] = React.useState<{ left: number; top: number } | null>(null);
  const [sub, setSub] = React.useState<{ index: number; box: DOMRect } | null>(null);
  const [focus, setFocus] = React.useState(-1);
  const hoverTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPos(place(at, el.offsetWidth, el.offsetHeight, side));
  }, [at, side, items]);

  React.useEffect(() => {
    if (side) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!(t instanceof Element) || !t.closest(".sh-menu")) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose, side]);

  const actionable = items.map((it, i) => ((it.kind ?? "item") === "item" || it.kind === "submenu" ? i : -1)).filter((i) => i >= 0);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const at = actionable.indexOf(focus);
      const next = e.key === "ArrowDown" ? actionable[(at + 1) % actionable.length] : actionable[(at - 1 + actionable.length) % actionable.length];
      setFocus(next ?? -1);
    } else if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") {
      const it = items[focus];
      if (!it) return;
      e.preventDefault();
      if (it.kind === "submenu") {
        const btn = ref.current?.querySelectorAll<HTMLElement>("[data-menu-index]")[actionable.indexOf(focus)];
        if (btn) setSub({ index: focus, box: btn.getBoundingClientRect() });
      } else if ((it.kind ?? "item") === "item" && e.key !== "ArrowRight") {
        const item = it as Extract<MenuItem, { onSelect: () => void }>;
        if (!item.disabled) {
          onClose();
          item.onSelect();
        }
      }
    } else if (e.key === "ArrowLeft" && side) {
      e.preventDefault();
      onClose();
    }
  };

  React.useEffect(() => {
    ref.current?.focus();
  }, []);

  const menu = (
    <div
      ref={ref}
      className="sh-menu"
      role="menu"
      aria-label={ariaLabel}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, minWidth }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) => {
        if (it.kind === "separator") return <div key={i} className="sh-menu-sep" role="separator" />;
        if (it.kind === "label") return <div key={i} className="sh-menu-label">{it.label}</div>;
        if (it.kind === "custom") return <React.Fragment key={i}>{it.render()}</React.Fragment>;
        if (it.kind === "submenu")
          return (
            <button
              key={i}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={sub?.index === i}
              data-menu-index={i}
              data-focus={focus === i ? "true" : undefined}
              className="sh-menu-item"
              onPointerEnter={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                if (hoverTimer.current) clearTimeout(hoverTimer.current);
                hoverTimer.current = setTimeout(() => setSub({ index: i, box }), 120);
                setFocus(i);
              }}
              onClick={(e) => setSub({ index: i, box: e.currentTarget.getBoundingClientRect() })}
            >
              <span className="sh-menu-icon">{it.icon}</span>
              <span className="sh-menu-text">{it.label}</span>
              <CaretRight size={12} weight="bold" className="sh-menu-caret" />
            </button>
          );
        return (
          <button
            key={i}
            type="button"
            role={it.checked !== undefined ? "menuitemcheckbox" : "menuitem"}
            aria-checked={it.checked}
            data-menu-index={i}
            data-focus={focus === i ? "true" : undefined}
            disabled={it.disabled}
            className={it.danger ? "sh-menu-item sh-menu-danger" : "sh-menu-item"}
            onPointerEnter={() => {
              if (hoverTimer.current) clearTimeout(hoverTimer.current);
              hoverTimer.current = setTimeout(() => setSub(null), 120);
              setFocus(i);
            }}
            onClick={() => {
              onClose();
              it.onSelect();
            }}
          >
            <span className="sh-menu-icon">{it.checked ? <Check size={14} weight="bold" /> : it.icon}</span>
            <span className="sh-menu-text">{it.label}</span>
            {it.shortcut ? <span className="sh-menu-shortcut">{it.shortcut}</span> : null}
          </button>
        );
      })}
      {sub && items[sub.index]?.kind === "submenu" ? (
        <Menu
          items={(items[sub.index] as Extract<MenuItem, { kind: "submenu" }>).items}
          at={sub.box}
          side
          onClose={() => {
            setSub(null);
            onClose();
          }}
        />
      ) : null}
    </div>
  );
  return side ? menu : createPortal(menu, document.body);
}

/** A plain popover card (colour picker, dropdown picker, error card). */
export function Popover({
  at,
  onClose,
  children,
  className,
  width,
}: {
  at: DOMRect | { x: number; y: number };
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  width?: number;
}): React.ReactElement {
  const ref = React.useRef<HTMLDivElement>(null);
  const [pos, setPos] = React.useState<{ left: number; top: number } | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el) setPos(place(at, el.offsetWidth, el.offsetHeight, false));
  }, [at]);
  React.useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);
  return createPortal(
    <div ref={ref} className={`sh-popover ${className ?? ""}`} style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width }}>
      {children}
    </div>,
    document.body,
  );
}
