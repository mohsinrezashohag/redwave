/**
 * HRM response DTOs — reps, rep documents, equipment. — Batch A #2
 *
 * PII redaction (#5): `payment_details` (rep) and `file_url` (document) are NULLED in the response unless
 * the caller has `hrm:edit` — so both are nullable here. `payment_details` is a free-form JSON blob →
 * `additionalProperties:true` (never `Record<string,never>`). `deposit_amount` is a money STRING (#1).
 */
import { ApiProperty } from '@nestjs/swagger';
import { EquipmentStatus, RepStatus } from '@prisma/client';
import { PageMetaResponse } from '../../../common/pagination/page.response';

export class RepResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "The rep's photo: a short-lived URL of their latest HR headshot. Null when there is none.",
  })
  photo_url!: string | null;

  @ApiProperty()
  rep_code!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Legacy / partner code (e.g. Redwave20). Imports resolve a rep by this OR rep_code.',
  })
  external_code!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Linked login user, if any.' })
  user_id!: string | null;

  @ApiProperty()
  full_name!: string;

  @ApiProperty()
  field_manager_id!: string;

  @ApiProperty({ enum: RepStatus })
  status!: RepStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  hire_date!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  termination_date!: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description: 'Sensitive payment info — NULLED unless the caller has hrm:edit.',
  })
  payment_details!: Record<string, unknown> | null;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: string;

  // ── Profile (client request 2026-11-11). DOB / contact / address are NULLED unless hrm:edit. ──

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'PII — null unless hrm:edit.' })
  date_of_birth!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'PII — null unless hrm:edit.' })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'PII — null unless hrm:edit.' })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'PII — null unless hrm:edit.' })
  address_street!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'PII — null unless hrm:edit.' })
  address_city!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'PII — null unless hrm:edit.' })
  address_province!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'PII — null unless hrm:edit.' })
  address_postal!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'L' })
  jacket_size!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'M' })
  tshirt_size!: string | null;

  @ApiProperty({ description: 'Whether a SIN is on file. The SIN itself is never in this response.' })
  sin_on_file!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '••• ••• 286',
    description: 'Masked SIN (last 3 digits) — null unless hrm:edit. Use POST …/sin/reveal for the full value.',
  })
  sin_masked!: string | null;

  @ApiProperty({
    type: () => RepBankingResponse,
    nullable: true,
    description:
      "Direct-deposit banking, account MASKED. null unless hrm:edit (or the rep's own profile). " +
      'Reveal via POST /v1/reps/{id}/banking/reveal.',
  })
  banking!: RepBankingResponse | null;
}

/** Banking as a response carries it: routing codes + the MASKED account. Never the account itself. */
export class RepBankingResponse {
  @ApiProperty({ example: '001' })
  institution_no!: string;

  @ApiProperty({ type: String, nullable: true, example: '12345' })
  transit_no!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '••••4567' })
  account_masked!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'TD Canada Trust', description: 'As entered, else the name for the institution number.' })
  bank_name!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Riley Rivera' })
  account_holder!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '000412345', description: 'Electronic routing number (EFT / direct deposit): 0 + institution + transit.' })
  routing_electronic!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '12345-004', description: 'Cheque (MICR) routing number: transit-institution.' })
  routing_cheque!: string | null;
}

/** POST /v1/reps/{id}/banking/reveal (hrm:edit; every call audited). */
export class RevealAccountResponse {
  @ApiProperty({ type: String, nullable: true, example: '1234567' })
  account_no!: string | null;
}

/** A rep's OWN profile (GET /v1/account/rep-profile) — the rep view plus their field manager's name. */
export class MyRepProfileResponse extends RepResponse {
  @ApiProperty({ type: String, nullable: true, description: 'Your field manager (a rep cannot list users).' })
  field_manager_name!: string | null;
}

/** The decrypted SIN from POST /v1/reps/{id}/sin/reveal (hrm:edit; every call is audited). */
export class RevealSinResponse {
  @ApiProperty({ type: String, nullable: true, example: '046 454 286', description: 'null when no SIN is on file.' })
  sin!: string | null;
}

/** Paginated list envelope (arch §5.1) — one page of reps + the meta. */
export class RepPageResponse {
  @ApiProperty({ type: () => [RepResponse] })
  data!: RepResponse[];

  @ApiProperty({ type: () => PageMetaResponse })
  meta!: PageMetaResponse;
}

export class RepDocumentResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  rep_id!: string;

  @ApiProperty()
  doc_type!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Storage reference — NULLED unless the caller has hrm:edit.' })
  file_url!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  uploaded_at!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: "When the document stops being valid (permits, PR card, driver's licence, passport).",
  })
  expires_on!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When the ID was issued (2026-11-12).' })
  issued_on!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Set while the document is in Recently deleted (always null on the live list).',
  })
  deleted_at!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'HR-confirmed name on the ID. NULLED unless the caller has hrm:edit.' })
  name_on_document!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'HR-confirmed date of birth on the ID. NULLED unless hrm:edit.' })
  date_of_birth!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '••••4567', description: 'Last four of the document number. NULLED unless hrm:edit; the full number is never returned.' })
  document_number_masked!: string | null;
}

/** A document in Recently deleted (GET /v1/reps/{id}/documents/deleted). Its file can't be opened. */
export class DeletedRepDocumentResponse extends RepDocumentResponse {
  @ApiProperty({ type: String, nullable: true, description: 'Who deleted it.' })
  deleted_by_name!: string | null;

  @ApiProperty({ type: String, format: 'date-time', description: 'When the daily purge removes it for good (30 days).' })
  purge_on!: string;
}

/** DELETE /v1/reps/{id}/documents/{docId} — moved to Recently deleted. */
export class RemovedRepDocumentResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: String, format: 'date-time', description: 'Restorable until then; removed for good after.' })
  purge_on!: string;
}

/** One consistency check on a read ID (never a claim that the document is genuine). */
export class IdCheckResponse {
  @ApiProperty({ enum: ['name', 'dates', 'not_expired', 'dob', 'mrz', 'mrz_expiry'] })
  key!: 'name' | 'dates' | 'not_expired' | 'dob' | 'mrz' | 'mrz_expiry';

  @ApiProperty()
  ok!: boolean;

  @ApiProperty({ example: 'The machine-readable strip checks out.' })
  message!: string;
}

/** What the document reader found — SUGGESTIONS for HR to confirm; nothing here is stored. */
export class DocumentReadResponse {
  @ApiProperty({ type: String, nullable: true, example: '2022-06-30' })
  issued_on!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '2032-06-30' })
  expires_on!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The name printed on the document.' })
  name_on_document!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '1994-03-21', description: 'Date of birth read off the document or its MRZ.' })
  date_of_birth!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Document number read off the document or its MRZ, for HR to confirm.' })
  document_number!: string | null;

  @ApiProperty({ type: () => [IdCheckResponse] })
  checks!: IdCheckResponse[];
}

/** One value in the Data accuracy comparison. `match` null = nothing to compare against. */
export class AccuracyCellResponse {
  @ApiProperty({ type: String, nullable: true })
  value!: string | null;

  @ApiProperty({ type: Boolean, nullable: true, description: 'true = agrees with the profile, false = differs, null = not compared.' })
  match!: boolean | null;
}

export class AccuracyProfileResponse {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: '1994-03-21' })
  date_of_birth!: string | null;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;
}

/** The HR-confirmed details of the latest live ID of one kind. */
export class AccuracySourceResponse {
  @ApiProperty()
  document_id!: string;

  @ApiProperty({ example: 'passport' })
  doc_type!: string;

  @ApiProperty({ type: () => AccuracyCellResponse })
  name!: AccuracyCellResponse;

  @ApiProperty({ type: () => AccuracyCellResponse })
  date_of_birth!: AccuracyCellResponse;

  @ApiProperty({ type: () => AccuracyCellResponse, description: 'Masked (last four only).' })
  document_number!: AccuracyCellResponse;

  @ApiProperty({ type: () => AccuracyCellResponse })
  issued_on!: AccuracyCellResponse;

  @ApiProperty({ type: () => AccuracyCellResponse })
  expires_on!: AccuracyCellResponse;

  @ApiProperty()
  expired!: boolean;
}

/** GET /v1/reps/{id}/data-accuracy (hrm:edit, 2026-11-13). */
export class DataAccuracyResponse {
  @ApiProperty({ type: () => AccuracyProfileResponse })
  profile!: AccuracyProfileResponse;

  @ApiProperty({ type: () => [AccuracySourceResponse] })
  sources!: AccuracySourceResponse[];

  @ApiProperty({ example: 1, description: 'How many values differ from the profile.' })
  differences!: number;
}

export class RepEquipmentResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  rep_id!: string;

  @ApiProperty()
  equipment_type!: string;

  @ApiProperty()
  identifier!: string;

  @ApiProperty({ type: String, example: '250.00', description: 'Decimal string — the deposit held.' })
  deposit_amount!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  assigned_date!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  returned_date!: string | null;

  @ApiProperty({ enum: EquipmentStatus })
  status!: EquipmentStatus;

  @ApiProperty({ description: 'Whether a photo or PDF is attached (opened through the file-url endpoint).' })
  has_file!: boolean;
}

/** A recently deleted asset (2026-12-27), restorable for 30 days. */
export class DeletedRepEquipmentResponse extends RepEquipmentResponse {
  @ApiProperty({ type: String, nullable: true, description: 'Who deleted it.' })
  deleted_by_name!: string | null;

  @ApiProperty({ type: String, format: 'date-time', description: 'When the daily purge removes it for good (30 days).' })
  purge_on!: string;
}

/** A rep birthday in the coming days (2026-11-16). Month/day only: the birth year and age are never sent. */
export class UpcomingBirthdayResponse {
  @ApiProperty()
  rep_id!: string;

  @ApiProperty()
  rep_code!: string;

  @ApiProperty()
  full_name!: string;

  @ApiProperty({ example: '03-21', description: "Month and day of the birthday ('MM-DD'). Never the year." })
  birthday!: string;

  @ApiProperty({ example: '2026-11-20', description: 'The coming occurrence, this year or next (not the birth year).' })
  next_date!: string;

  @ApiProperty({ example: 4, description: '0 = today.' })
  days_until!: number;

  @ApiProperty({ type: String, nullable: true, description: 'Latest HR headshot (short-lived URL), else null.' })
  photo_url!: string | null;
}
