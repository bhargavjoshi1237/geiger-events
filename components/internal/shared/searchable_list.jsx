"use client";

import React, { useMemo, useState } from "react";
import { SearchX } from "lucide-react";

import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { ListPagination, usePagination } from "./pagination";
import { SearchInput, SectionEmpty, Toolbar } from "./screen_kit";

// A list of cards with the same controls as the list pages: filter and search above, page size and pages below.
// `textOf(item)` is what search looks in. `isOn(item)` adds the on/off filter, and its count is how many are on.
export function SearchableList({
  items,
  itemLabel,
  textOf,
  isOn,
  onLabel = "On This Event",
  offLabel = "Not On This Event",
  className = "space-y-2.5",
  children,
}) {
  const [search, setSearch] = useState("");
  const [show, setShow] = useState("all");

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (isOn && show !== "all" && Boolean(isOn(item)) !== (show === "on")) return false;
      return !term || String(textOf(item) || "").toLowerCase().includes(term);
    });
  }, [items, search, show, textOf, isOn]);
  const pager = usePagination(filtered, { pageSize: 10, resetKey: `${search}|${show}` });
  const onCount = isOn ? items.filter(isOn).length : 0;

  return (
    <div className="space-y-4">
      <Toolbar>
        <div className="flex items-center gap-2">
          {isOn ? (
            <FilterDropdown
              value={show}
              onValueChange={setShow}
              options={[
                { value: "all", label: `All ${itemLabel.charAt(0).toUpperCase()}${itemLabel.slice(1)}` },
                { value: "on", label: `${onLabel} (${onCount})` },
                { value: "off", label: `${offLabel} (${items.length - onCount})` },
              ]}
              height="h-9"
            />
          ) : null}
        </div>
        <SearchInput value={search} onChange={setSearch} placeholder={`Search ${itemLabel}…`} />
      </Toolbar>

      {filtered.length ? (
        <>
          <div className={className}>{pager.pageItems.map(children)}</div>
          <ListPagination {...pager} itemLabel={itemLabel} />
        </>
      ) : (
        <SectionEmpty
          compact
          icon={SearchX}
          title={`No ${itemLabel} match`}
          description="Try a different search or filter."
          actionLabel="Clear Filters"
          onAction={() => {
            setSearch("");
            setShow("all");
          }}
        />
      )}
    </div>
  );
}
