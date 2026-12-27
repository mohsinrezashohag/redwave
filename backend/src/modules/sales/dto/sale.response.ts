/**
 * Sales response DTOs — the documented shapes the SalesController returns, so the OpenAPI contract
 * carries real response schemas (the frontend aliases these instead of hand-writing types). — Batch A #2
 *
 * MONEY DISCIPLINE (#1): every Decimal field is a decimal STRING, never a number — the snapshot money
 * fields (`rate_applied`, `commission_paid`, `incentive_amount`) are `string | null` (NULL until paid, #2).
 * Nullable/enum/nested fields carry an EXPLICIT `type`/`enum` so swagger reflection never degrades them
 * to `Record<string, never>` (the documented quirk). — CLAUDE §13
 */
import { SALE_TYPES, type SaleTypeKey } from '../sale-type.logic';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SaleItemStatus, SaleStatus } from '@prisma/client';
import { PageMetaResponse } from '../../../common/pagination/page.response';

/** The 4-field pay period DERIVED onto a sale by list/findOne (sale_date → period). NOT the full Pay Run shape. */
export class SalePayPeriodResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 3 })
  period_number!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  start_date!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  end_date!: string;
}

/** The item's product, for display — the type key alone can't name a speed. */
export class SaleItemProductResponse {
  @ApiProperty({ example: 'Fibre 1gig/2.5gig' })
  name!: string;
}

export class SaleItemResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  sale_id!: string;

  @ApiProperty()
  product_id!: string;

  @ApiProperty({ type: () => SaleItemProductResponse, description: 'The product this item sold (name only).' })
  product!: SaleItemProductResponse;

  @ApiProperty({ type: String, example: 'internet', description: 'Product-type catalogue key (snapshot).' })
  product_type!: string;

  @ApiProperty({ description: 'internet && !greenfield — the only items that count toward the tier tally.' })
  counts_toward_tally!: boolean;

  @ApiProperty({ enum: SaleItemStatus })
  item_status!: SaleItemStatus;

  // ── Frozen snapshot (set ONCE at pay-run finalize; non-null only on PAID items — #2). ──────────────
  @ApiProperty({ type: String, nullable: true, example: '145.00', description: 'Decimal string. Frozen rate.' })
  rate_applied!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '145.00',
    description: 'Decimal string. Non-null = PAID (the clawable signal). base + incentive.',
  })
  commission_paid!: string | null;

  @ApiProperty({ type: String, nullable: true })
  incentive_id!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '20.00', description: 'Decimal string. Frozen incentive.' })
  incentive_amount!: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '110.00',
    description:
      'Sales export only (2026-11-15): the rep rate IN FORCE on the sale date for an item not yet paid, resolved like the pay run. An estimate, never stored; null when the item is paid or no rate is set.',
  })
  estimated_rate?: string | null;
}

/** Which details of an imported sale sit on a stand-in (2026-11-30). — sales/sale-missing.logic */
export class SaleMissingDetailsResponse {
  @ApiProperty({ description: 'On the system Unassigned rep.' })
  rep!: boolean;

  @ApiProperty({ description: 'On the system Unassigned client.' })
  client!: boolean;

  @ApiProperty({ description: 'A product was left off (or the client is unassigned).' })
  products!: boolean;

  @ApiProperty({ description: "The sale date could not be read; today's date was used." })
  sale_date!: boolean;

  @ApiProperty({ description: 'The customer name was missing.' })
  customer!: boolean;
}

export class SaleResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: '2026-01-10-VF', description: 'Composite Sale ID (sale_date[-mpu]-client[-N]).' })
  sale_code!: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'GOVERNS the pay period (#7).' })
  sale_date!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Reference only — drives no logic.' })
  activation_date!: string | null;

  @ApiProperty()
  rep_id!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'Redwave20',
    description:
      "Agent ID as the CLIENT sees it (reps.external_code) — what a partner's own roster is keyed by. " +
      'Null for a rep with no partner code; render `rep_external_code ?? rep_code`, the same pairing the ' +
      'client statement freezes.',
  })
  rep_external_code?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'RW-D-0001',
    description: 'Internal rep code (reps.rep_code) — our own tie-out, and the Agent ID fallback.',
  })
  rep_code?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The rep who sold it.' })
  rep_name?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: "The selling rep's photo (HR headshot), short-lived URL." })
  rep_photo_url?: string | null;

  @ApiProperty()
  client_id!: string;

  @ApiProperty()
  customer_name!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Given name (the client bill prints it separately).' })
  customer_first_name!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Family name.' })
  customer_last_name!: string | null;

  @ApiProperty()
  street!: string;

  @ApiProperty()
  city!: string;

  @ApiProperty()
  province_state!: string;

  @ApiProperty()
  postal_code!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Customer phone, when given.' })
  customer_phone!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Customer email, when given (admins only).' })
  customer_email!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '49.895136, -97.138374', description: 'Customer GPS location, as typed.' })
  gps_location!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'ORD-55821', description: 'PC ID / order number.' })
  pc_id!: string | null;

  @ApiProperty({
    required: false,
    description: "True when this caller may not see the customer phone and one is on file (admins only, 2026-12-27).",
  })
  customer_phone_hidden?: boolean;

  @ApiProperty({
    required: false,
    description: 'True when this caller may not see the customer email and one is on file (admins only, 2026-12-28).',
  })
  customer_email_hidden?: boolean;

  @ApiProperty({ type: String, nullable: true })
  mpu_id!: string | null;

  @ApiProperty({ description: 'Derived from sale_type (true only for greenfield). The pay run reads it (#9).' })
  is_greenfield!: boolean;

  @ApiProperty({ enum: SALE_TYPES, description: 'Regular / Greenfield / MDU / FTTN / Walleye / Drop permit.' })
  sale_type!: SaleTypeKey;

  @ApiProperty({ enum: SaleStatus })
  status!: SaleStatus;

  @ApiProperty({ type: String, nullable: true })
  validated_by!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  validated_at!: string | null;

  @ApiProperty({ type: String, nullable: true })
  pay_run_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: string;

  @ApiProperty({ type: () => [SaleItemResponse] })
  sale_items!: SaleItemResponse[];

  @ApiPropertyOptional({
    type: () => SalePayPeriodResponse,
    nullable: true,
    description: 'Derived from sale_date on list/findOne; absent on create/edit/validate responses.',
  })
  pay_period?: SalePayPeriodResponse | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '30.00',
    description: 'Sales export only (2026-11-15): total recovered from this sale by clawbacks. null = none.',
  })
  clawback_total?: string | null;

  // ── Possible duplicate (client meeting 2026-11-16) ──────────────────────────────────────────────
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Set when another live sale for this client has the same MPU, street address + city, or customer name. The sale is held (status entered) until approved.',
  })
  duplicate_of_sale_id!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['mpu', 'address', 'name'],
    description: 'Why the sale was flagged (2026-11-28). null when not flagged.',
  })
  duplicate_reason!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The original sale’s Sale ID, for display.' })
  duplicate_of_sale_code?: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When the duplicate was approved.' })
  duplicate_approved_at!: string | null;

  @ApiProperty({ type: [String], description: 'What an import left empty on this sale, one message each (2026-11-30). Empty when none or checked.' })
  import_warnings!: string[];

  // ── 5-day edit window (client meeting 2026-11-16) — the FE does no date math ─────────────────────
  @ApiPropertyOptional({ type: String, example: '2026-11-21', description: 'Last Winnipeg day this sale may be edited.' })
  edit_window_ends_on?: string;

  @ApiPropertyOptional({ description: 'True while the sale may be edited (status entered/validated AND inside the window).' })
  editable?: boolean;

  @ApiPropertyOptional({ description: 'True when an edit request for this sale is waiting for a decision.' })
  has_pending_edit_request?: boolean;

  @ApiPropertyOptional({
    type: () => SaleMissingDetailsResponse,
    nullable: true,
    description: 'What an import left on a stand-in and may be completed (POST …/complete-missing). null when nothing is.',
  })
  missing_details?: SaleMissingDetailsResponse | null;
}

export class BulkValidateItemResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  ok!: boolean;

  @ApiPropertyOptional({ type: String, description: 'Failure reason when ok=false.' })
  error?: string;
}

export class BulkValidateResultResponse {
  @ApiProperty({ example: 5 })
  validated!: number;

  @ApiProperty({ example: 1 })
  failed!: number;

  @ApiProperty({ type: () => [BulkValidateItemResponse] })
  results!: BulkValidateItemResponse[];
}

/** Soft-delete returns only the identifier + new status (the row is preserved). */
export class DeletedSaleResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: SaleStatus, example: 'deleted' })
  status!: SaleStatus;
}

/** Paginated list envelope (arch §5.1) — one page of sales + the meta. */
export class SalePageResponse {
  @ApiProperty({ type: () => [SaleResponse] })
  data!: SaleResponse[];

  @ApiProperty({ type: () => PageMetaResponse })
  meta!: PageMetaResponse;
}
