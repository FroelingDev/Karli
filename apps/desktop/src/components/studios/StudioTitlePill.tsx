import * as React from "react";
import { CaretDown } from "@phosphor-icons/react";

/*
 * The pill every studio shows at the top centre, in the row of the floating studio header
 * (tabs on the left, Share / Show chat / Close on the right). Docs, Slides and the Whiteboard
 * draw their own; every other studio uses this one so they all read as one family.
 */

export interface StudioTitlePillProps {
  /** The artifact type's icon, shown before the title. */
  icon: React.ReactNode;
  title: string;
  /** A short muted note after the title, such as "12s · 30fps". */
  meta?: React.ReactNode;
  /** Buttons before the title, such as a sidebar toggle. */
  leading?: React.ReactNode;
  /** Buttons after the title, behind a thin separator. */
  trailing?: React.ReactNode;
  /** What the title opens. Given, the title gets a caret and opens it as a menu. */
  menu?: (close: () => void) => React.ReactNode;
  /** Instead of `menu`: the title hands its box to the studio, which opens its own menu. */
  onTitleClick?: (box: DOMRect) => void;
  titleExpanded?: boolean;
  disabled?: boolean;
}

export function StudioTitlePill({
  icon,
  title,
  meta,
  leading,
  trailing,
  menu,
  onTitleClick,
  titleExpanded,
  disabled,
}: StudioTitlePillProps): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  const opens = Boolean(menu || onTitleClick) && !disabled;

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="karli-titlebar">
      <div className="karli-titlepill">
        {leading}
        <div className="karli-titlepill-wrap">
          <button
            type="button"
            className="karli-titlepill-btn"
            aria-haspopup={opens ? "menu" : undefined}
            aria-expanded={opens ? open || Boolean(titleExpanded) : undefined}
            disabled={!opens}
            onClick={(e) => {
              if (onTitleClick) onTitleClick(e.currentTarget.getBoundingClientRect());
              else setOpen((o) => !o);
            }}
          >
            <span className="karli-titlepill-icon">{icon}</span>
            <span className="karli-titlepill-title">{title}</span>
            {meta ? <span className="karli-titlepill-meta">{meta}</span> : null}
            {opens ? <CaretDown size={12} weight="bold" /> : null}
          </button>
          {open && menu ? (
            <>
              <div className="karli-pill-scrim" onClick={close} />
              <div className="karli-pill-menu" role="menu">
                {menu(close)}
              </div>
            </>
          ) : null}
        </div>
        {trailing ? (
          <>
            <span className="karli-pill-sep" aria-hidden="true" />
            {trailing}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** A round icon button that sits inside the title pill. */
export function PillButton({
  label,
  title,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  title?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="karli-pill-btn"
      aria-label={label}
      title={title ?? label}
      aria-pressed={active === undefined ? undefined : active}
      data-on={active || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function PillMenuItem({
  icon,
  disabled,
  checked,
  onSelect,
  children,
}: {
  icon?: React.ReactNode;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      disabled={disabled}
      onClick={onSelect}
    >
      {icon ? <span className="karli-pill-menu-icon">{icon}</span> : null}
      <span className="karli-pill-menu-text">{children}</span>
    </button>
  );
}

export function PillMenuLabel({ children }: { children: React.ReactNode }): React.ReactElement {
  return <p className="karli-pill-menu-label">{children}</p>;
}
