/**
 * Display helpers for the Billing screen (2026-11-30) — PURE. The server prices every sale (#3); these only
 * arrange its rows for reading:
 *  - `groupByCustomer`: a customer with several sales becomes one collapsible group with a subtotal;
 *  - `summariseUnpriced`: the missing-rate list, one line per client + product instead of one per sale.
 * Subtotals use `sumMoney` (integer cents), a display total like every other in the UI (§13.6).
 */
import { sumMoney } from '../../lib/format/money';
import type { BillingRangeClient, BillingRangeLine } from './billing.types';

export interface CustomerGroup {
  key: string;
  customer: string;
  lines: BillingRangeLine[];
  subtotal: string;
  /** Distinct agent names on the group's sales, in first-seen order. */
  agents: string[];
}

/** Case and spacing do not split a customer: "Tweet test" and "Tweet  Test" are one group. */
export function customerKey(name: string | null | undefined): string {
  return (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function displayCustomer(line: Pick<BillingRangeLine, 'customer_name' | 'customer_first_name' | 'customer_last_name'>): string {
  const pair = `${line.customer_first_name ?? ''} ${line.customer_last_name ?? ''}`.trim();
  return pair || line.customer_name || '—';
}

/** Groups in order of their earliest sale date, then name; sales inside a group keep sale-date order. */
export function groupByCustomer(lines: BillingRangeLine[]): CustomerGroup[] {
  const byKey = new Map<string, BillingRangeLine[]>();
  for (const line of lines) {
    const key = customerKey(displayCustomer(line));
    const bucket = byKey.get(key);
    if (bucket) bucket.push(line);
    else byKey.set(key, [line]);
  }
  const groups: CustomerGroup[] = [];
  for (const [key, members] of byKey) {
    const sorted = [...members].sort((a, b) => a.sale_date.localeCompare(b.sale_date) || a.sort_order - b.sort_order);
    const agents: string[] = [];
    for (const l of sorted) {
      const agent = l.rep_name ?? '';
      if (agent && !agents.includes(agent)) agents.push(agent);
    }
    groups.push({
      key,
      customer: displayCustomer(sorted[0]),
      lines: sorted,
      subtotal: sumMoney(sorted.map((l) => l.line_total)),
      agents,
    });
  }
  return groups.sort(
    (a, b) => a.lines[0].sale_date.localeCompare(b.lines[0].sale_date) || a.customer.localeCompare(b.customer),
  );
}

export interface UnpricedSummary {
  client_code: string;
  product_name: string;
  sales: number;
  first_date: string;
  last_date: string;
}

/** One entry per client + product with no billing rate, with how many sales and over which dates. */
export function summariseUnpriced(clients: BillingRangeClient[]): UnpricedSummary[] {
  const out = new Map<string, UnpricedSummary>();
  for (const c of clients) {
    for (const u of c.unpriced) {
      const key = `${c.client_code}|${u.product_name}`;
      const entry = out.get(key);
      if (entry) {
        entry.sales += 1;
        if (u.sale_date < entry.first_date) entry.first_date = u.sale_date;
        if (u.sale_date > entry.last_date) entry.last_date = u.sale_date;
      } else {
        out.set(key, { client_code: c.client_code, product_name: u.product_name, sales: 1, first_date: u.sale_date, last_date: u.sale_date });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.client_code.localeCompare(b.client_code) || b.sales - a.sales || a.product_name.localeCompare(b.product_name));
}
