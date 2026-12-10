import * as React from "react";
import { Funnel, MagnifyingGlass, SortAscending, SortDescending, X } from "@phosphor-icons/react";
import {
  colToLetters,
  filterColumnValues,
  type Calc,
  type ColumnFilterCriteria,
  type SheetData,
} from "@karli/sheets";
import { Popover } from "./SheetMenu";

export interface SheetFilterPopoverProps {
  sheet: SheetData;
  si: number;
  calc: Calc;
  col: number;
  at: DOMRect;
  onSort: (direction: "ascending" | "descending") => void;
  onApplyColumnFilter: (col: number, criteria: ColumnFilterCriteria | null) => void;
  onClearAllFilters: () => void;
  onClose: () => void;
}

/** Column filter popover: sort, search, unique value checkboxes, and clear actions. */
export function SheetFilterPopover({
  sheet,
  si,
  calc,
  col,
  at,
  onSort,
  onApplyColumnFilter,
  onClearAllFilters,
  onClose,
}: SheetFilterPopoverProps): React.ReactElement {
  const existing = sheet.filter?.columns?.[String(col)];
  const values = React.useMemo(() => filterColumnValues(sheet, si, calc, col), [sheet, si, calc, col]);
  const [search, setSearch] = React.useState(existing?.textContains ?? "");
  const [hidden, setHidden] = React.useState<Set<string>>(() => new Set(existing?.hiddenValues ?? []));

  const visibleValues = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return values;
    return values.filter((v) => v.value.toLowerCase().includes(q));
  }, [search, values]);

  const toggleVal = (val: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(val)) next.delete(val);
      else next.add(val);
      return next;
    });
  };

  const selectAll = () => setHidden(new Set());
  const clearAll = () => setHidden(new Set(values.map((v) => v.value)));

  const commit = () => {
    const hiddenList = [...hidden];
    const q = search.trim();
    if (hiddenList.length === 0 && !q) {
      onApplyColumnFilter(col, null);
    } else {
      onApplyColumnFilter(col, {
        ...(hiddenList.length > 0 ? { hiddenValues: hiddenList } : {}),
        ...(q ? { textContains: q } : {}),
      });
    }
    onClose();
  };

  return (
    <Popover at={at} onClose={onClose} width={256}>
      <div className="sh-filter-pop" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sh-filter-head">
          <span className="sh-filter-title">
            <Funnel size={13} weight="fill" />
            <span>Filter column {colToLetters(col)}</span>
          </span>
          <button type="button" className="sh-chart-btn" onClick={onClose} aria-label="Close filter">
            <X size={13} />
          </button>
        </div>

        <div className="sh-filter-sort-row">
          <button
            type="button"
            className="sh-filter-sort-btn"
            onClick={() => {
              onSort("ascending");
              onClose();
            }}
          >
            <SortAscending size={14} />
            <span>Sort A → Z</span>
          </button>
          <button
            type="button"
            className="sh-filter-sort-btn"
            onClick={() => {
              onSort("descending");
              onClose();
            }}
          >
            <SortDescending size={14} />
            <span>Sort Z → A</span>
          </button>
        </div>

        <div className="sh-filter-search">
          <MagnifyingGlass size={13} />
          <input
            value={search}
            placeholder="Filter by text…"
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
            }}
          />
        </div>

        <div className="sh-filter-bulk">
          <button type="button" onClick={selectAll}>
            Select all
          </button>
          <button type="button" onClick={clearAll}>
            Clear
          </button>
          <span className="sh-filter-count">
            {values.length - hidden.size}/{values.length}
          </span>
        </div>

        <div className="sh-filter-list">
          {visibleValues.length === 0 ? (
            <div className="sh-filter-empty">No matching values</div>
          ) : (
            visibleValues.map((item) => {
              const checked = !hidden.has(item.value);
              return (
                <label key={item.value} className="sh-filter-row">
                  <input type="checkbox" checked={checked} onChange={() => toggleVal(item.value)} />
                  <span className="sh-filter-val">{item.value}</span>
                  <span className="sh-filter-num">{item.count}</span>
                </label>
              );
            })
          )}
        </div>

        <div className="sh-filter-foot">
          <button
            type="button"
            className="sh-filter-link"
            onClick={() => {
              onClearAllFilters();
              onClose();
            }}
          >
            Remove filter
          </button>
          <button type="button" className="sh-filter-apply" onClick={commit}>
            Apply
          </button>
        </div>
      </div>
    </Popover>
  );
}
