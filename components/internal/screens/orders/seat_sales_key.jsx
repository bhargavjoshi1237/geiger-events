"use client";

import React from "react";

import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@geiger/ui/table";
import { Swatch } from "@/components/internal/screens/events/seating/kind_dialog";

import { STATUS_LABELS, extrasText, moneyTexts, salesBySection, soldOf, splitText, zoneNames } from "./seat_sales";

const HEAD = "h-9 px-2 text-[11px] first:pl-0 last:pr-0";
const CELL = "px-2 py-2.5 align-top first:pl-0 last:pr-0";
const FIGURE = `${CELL} whitespace-nowrap text-right tabular-nums text-foreground`;

const count = (n) => (n == null ? "–" : n.toLocaleString("en-US"));

function Head({ labels }) {
  return (
    <TableHeader className="bg-transparent">
      <TableRow className="hover:bg-transparent">
        {labels.map((label, i) => (
          <TableHead key={label} scope="col" className={i ? `${HEAD} text-right` : HEAD}>
            {label}
          </TableHead>
        ))}
      </TableRow>
    </TableHeader>
  );
}

function NameCell({ color, name, notes = [] }) {
  return (
    <TableHead scope="row" className={`${CELL} h-auto text-sm font-medium normal-case tracking-normal text-foreground`}>
      <span className="flex items-start gap-2">
        {color ? <Swatch color={color} className="mt-1 h-3 w-3" /> : null}
        <span className="min-w-0">
          <span className="block break-words">{name}</span>
          {notes.filter(Boolean).map((note) => (
            <span key={note} className="block text-xs font-normal text-text-secondary">
              {note}
            </span>
          ))}
        </span>
      </span>
    </TableHead>
  );
}

function MoneyCell({ money, event }) {
  return (
    <TableCell className={FIGURE}>
      {moneyTexts(money, event).map((text) => (
        <span key={text} className="block">
          {text}
        </span>
      ))}
    </TableCell>
  );
}

function poolNotes(pool) {
  const shared = pool.zones.length > 1;
  return [
    `Standing${shared ? ", one total" : ""}${pool.ticketName ? ` · ${pool.ticketName}` : ""}`,
    pool.off ? `${count(pool.off)} not on sale` : "",
    pool.bundled ? `${count(pool.bundled)} sold in bundles, not in the money` : "",
  ];
}

const poolRow = (pool, color) => ({ key: pool.key, color, name: zoneNames(pool), notes: poolNotes(pool), sold: soldOf(pool.sold, pool.capacity), left: pool.left, money: pool.money });

// What each thing sold, what's left and the money, over one total that is the same whichever way it's split.
function SalesTable({ what, rows, sales, event }) {
  const { totals, standing, standingTotals } = sales;
  const unlimited = standing.some((pool) => pool.left == null);
  return (
    <Table>
      <caption className="sr-only">Seats sold, seats left and money for each {what.toLowerCase()}</caption>
      <Head labels={[what, "Sold", "Left", "Sold for"]} />
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.key} className="hover:bg-transparent">
            <NameCell color={row.color} name={row.name} notes={row.notes} />
            <TableCell className={FIGURE}>{row.sold}</TableCell>
            <TableCell className={FIGURE}>{count(row.left)}</TableCell>
            <MoneyCell money={row.money} event={event} />
          </TableRow>
        ))}
      </TableBody>
      <TableFooter className="bg-transparent">
        <TableRow className="hover:bg-transparent">
          <NameCell name="Total" />
          <TableCell className={FIGURE}>{count(totals.sold + standingTotals.sold)}</TableCell>
          <TableCell className={FIGURE}>{unlimited ? "–" : count(totals.open + standingTotals.left)}</TableCell>
          <MoneyCell money={sales.money} event={event} />
        </TableRow>
      </TableFooter>
    </Table>
  );
}

// Every colour on the map.
export function PriceKey({ sales, event, noTicketColor }) {
  const rows = [
    ...sales.groups.map((group) => ({
      key: group.key,
      color: group.color || noTicketColor,
      name: group.name,
      notes: [splitText(group), extrasText(group)],
      sold: count(group.sold),
      left: group.open,
      money: group.money,
    })),
    ...sales.standing.map((pool) => poolRow(pool, pool.color || noTicketColor)),
  ];
  return <SalesTable what={sales.levels.length ? "Price level" : "Ticket"} rows={rows} sales={sales} event={event} />;
}

// Every section. A big venue has dozens, so the list scrolls beside the map.
export function SectionKey({ sales, event, sections }) {
  const rows = salesBySection(sales, sections).map(({ key, section, tally, pool }) =>
    pool
      ? poolRow(pool)
      : { key, name: section.name || "Section", notes: [extrasText(tally)], sold: soldOf(tally.sold, tally.seats), left: tally.open, money: tally.money },
  );
  return (
    <div tabIndex={0} role="group" aria-label="Sales by section" className="max-h-[38rem] overflow-y-auto">
      <SalesTable what="Section" rows={rows} sales={sales} event={event} />
    </div>
  );
}

// How many seats are in each status, with standing places beside them when the map has any.
export function StatusKey({ sales, colors }) {
  const { totals, standing, standingTotals } = sales;
  const zones = standing.length > 0;
  const unlimited = standing.some((pool) => pool.left == null);
  const places = { sold: standingTotals.sold, open: unlimited ? null : standingTotals.left, off: standingTotals.off };
  const shown = Object.keys(STATUS_LABELS).filter((status) => !["checkout", "off"].includes(status) || totals[status] || places[status]);
  return (
    <Table>
      <caption className="sr-only">How many seats are sold, given away, held and open</caption>
      <Head labels={["Status", "Seats", ...(zones ? ["Standing"] : [])]} />
      <TableBody>
        {shown.map((status) => (
          <TableRow key={status} className="hover:bg-transparent">
            <NameCell color={colors[status]} name={STATUS_LABELS[status]} />
            <TableCell className={FIGURE}>{count(totals[status])}</TableCell>
            {zones ? <TableCell className={FIGURE}>{count(places[status])}</TableCell> : null}
          </TableRow>
        ))}
      </TableBody>
      <TableFooter className="bg-transparent">
        <TableRow className="hover:bg-transparent">
          <NameCell name="Total" />
          <TableCell className={FIGURE}>{count(totals.seats)}</TableCell>
          {zones ? <TableCell className={FIGURE}>{unlimited ? "–" : count(standingTotals.capacity)}</TableCell> : null}
        </TableRow>
      </TableFooter>
    </Table>
  );
}
