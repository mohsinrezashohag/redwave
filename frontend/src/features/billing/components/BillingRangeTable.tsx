/**
 * BillingRangeTable — one client's billable sales on the Billing screen (2026-11-30), built for reading:
 *  - a customer with several sales is ONE collapsible row (count + subtotal); click to see the sales;
 *  - Internet / TV / Home phone each show the amount when sold (including $0.00) and "—" when not, instead of
 *    a check column plus a price column;
 *  - the address is one truncated line (full text on hover / focus);
 *  - money is right-aligned and never wraps; Agent (left) and Total (right) stay put while scrolling sideways;
 *  - 25 customers per page.
 * Every amount is the server's (#1/#3); a group subtotal is a display sum in integer cents (§13.6). The export
 * file is NOT built from this view: it stays one flat row per sale. Tokens only.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { Badge, Table, TBody, TD, TH, THead, TR, Tooltip } from '../../../components/ui';
import { Pager } from '../../../components/data/Pager';
import { money } from '../../../lib/format/money';
import { displayDate } from '../../../lib/format/date';
import { displayCustomer, groupByCustomer, type CustomerGroup } from '../billingRange.logic';
import type { BillingRangeLine } from '../billing.types';
import styles from './billing.module.css';

const PAGE_SIZE = 25;

const agentLabel = (l: BillingRangeLine) => l.rep_name ?? '—';
const agentCode = (l: BillingRangeLine) => l.rep_external_code ?? l.rep_code ?? '';

function Address({ text }: { text: string | null }) {
  if (!text) return <span className={styles.subtle}>—</span>;
  return (
    <Tooltip content={text}>
      <span className={styles.address} tabIndex={0}>
        {text}
      </span>
    </Tooltip>
  );
}

/** The amount when the item was sold ($0.00 included), "—" when it was not. */
function Sold({ sold, value, currency }: { sold: boolean; value: string; currency: string }) {
  return sold ? <span className={styles.money}>{money(value, currency)}</span> : <span className={styles.subtle}>—</span>;
}

function TotalCell({ value, currency, missing }: { value: string; currency: string; missing: string[] }) {
  return (
    <span className={styles.totalCell}>
      {missing.length > 0 && (
        <Tooltip content={`No billing rate: ${missing.join(', ')}`}>
          <span className={styles.missingIcon} tabIndex={0} aria-label={`No billing rate: ${missing.join(', ')}`}>
            <AlertTriangle size={14} />
          </span>
        </Tooltip>
      )}
      <span className={styles.money}>{money(value, currency)}</span>
    </span>
  );
}

export function BillingRangeTable({ lines, currency }: { lines: BillingRangeLine[]; currency: string }) {
  const groups = useMemo(() => groupByCustomer(lines), [lines]);
  const showOther = lines.some((l) => Number(l.other_total) !== 0);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Set<string>>(new Set());

  // New data (another range or client) starts again on page 1, all groups closed.
  useEffect(() => {
    setPage(1);
    setOpen(new Set());
  }, [lines]);

  const pageCount = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const shown = groups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const saleCells = (l: BillingRangeLine) => (
    <>
      <TD>
        <span className="mono">{displayDate(l.sale_date)}</span>
      </TD>
      <TD>
        <Address text={l.address} />
      </TD>
      <TD>{l.product_name || l.products_summary || '—'}</TD>
      <TD numeric>
        <Sold sold={l.has_internet} value={l.internet_rate} currency={currency} />
      </TD>
      <TD numeric>
        <Sold sold={l.has_tv} value={l.tv_rate} currency={currency} />
      </TD>
      <TD numeric>
        <Sold sold={l.has_home_phone} value={l.hp_rate} currency={currency} />
      </TD>
      <TD numeric>
        <span className={styles.money}>{money(l.bundle_bonus, currency)}</span>
      </TD>
      <TD numeric>
        <span className={styles.money}>{money(l.spiff, currency)}</span>
      </TD>
      {showOther && (
        <TD numeric>
          <span className={styles.money}>{money(l.other_total, currency)}</span>
        </TD>
      )}
    </>
  );

  const agentCell = (l: BillingRangeLine) => (
    <TD className={styles.stickyLeft}>
      <div className={styles.nowrap}>{agentLabel(l)}</div>
      <div className={styles.subtle}>{agentCode(l)}</div>
    </TD>
  );

  const groupRow = (g: CustomerGroup) => {
    const isOpen = open.has(g.key);
    const first = g.lines[0].sale_date;
    const last = g.lines[g.lines.length - 1].sale_date;
    const missing = [...new Set(g.lines.flatMap((l) => l.missing_rates))];
    // Address, Product, Internet, TV, Home phone, Bundle, Spiff (+ Other): the group row leaves them empty.
    const span = 7 + (showOther ? 1 : 0);
    return (
      <Fragment key={g.key}>
        <TR className={styles.groupRow}>
          <TD className={styles.stickyLeft}>
            <div className={styles.nowrap}>{g.agents.length === 1 ? g.agents[0] : `${g.agents.length} agents`}</div>
          </TD>
          <TD>
            <button
              type="button"
              className={styles.groupToggle}
              aria-expanded={isOpen}
              onClick={() => toggle(g.key)}
            >
              {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span>{g.customer}</span>
              <Badge tone="neutral">{g.lines.length} sales</Badge>
            </button>
          </TD>
          <TD>
            <span className="mono">{first === last ? displayDate(first) : `${displayDate(first)} – ${displayDate(last)}`}</span>
          </TD>
          <TD colSpan={span} />
          <TD numeric className={styles.stickyRight}>
            <TotalCell value={g.subtotal} currency={currency} missing={missing} />
          </TD>
        </TR>
        {isOpen &&
          g.lines.map((l) => (
            <TR key={l.sale_id} className={styles.childRow}>
              {agentCell(l)}
              <TD>
                <span className={styles.childCustomer}>{displayCustomer(l)}</span>
              </TD>
              {saleCells(l)}
              <TD numeric className={styles.stickyRight}>
                <TotalCell value={l.line_total} currency={currency} missing={l.missing_rates} />
              </TD>
            </TR>
          ))}
      </Fragment>
    );
  };

  return (
    <div className={styles.rangeTable}>
      <Table>
        <THead>
          <TR>
            <TH className={styles.stickyLeftHead}>Agent</TH>
            <TH>Customer</TH>
            <TH>Sale date</TH>
            <TH>Address</TH>
            <TH>Product</TH>
            <TH align="right">Internet</TH>
            <TH align="right">TV</TH>
            <TH align="right">Home phone</TH>
            <TH align="right">Bundle</TH>
            <TH align="right">Spiff</TH>
            {showOther && <TH align="right">Other</TH>}
            <TH align="right" className={styles.stickyRightHead}>
              Total
            </TH>
          </TR>
        </THead>
        <TBody>
          {shown.map((g) =>
            g.lines.length > 1 ? (
              groupRow(g)
            ) : (
              <TR key={g.key}>
                {agentCell(g.lines[0])}
                <TD>{g.customer}</TD>
                {saleCells(g.lines[0])}
                <TD numeric className={styles.stickyRight}>
                  <TotalCell value={g.lines[0].line_total} currency={currency} missing={g.lines[0].missing_rates} />
                </TD>
              </TR>
            ),
          )}
        </TBody>
      </Table>
      <Pager page={page} pageCount={pageCount} total={groups.length} noun="customers" onPageChange={setPage} />
    </div>
  );
}
