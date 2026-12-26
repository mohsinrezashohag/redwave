/**
 * Rep form — the zod schema + the form → API body mapping for Add / Edit rep. Pure (no React).
 *
 * The checks MIRROR the server's (hrm/rep-profile.logic + RepsService) so a rep sees the problem inline as
 * they type; the server re-validates everything and is the real gate (422).
 *   - SIN: 9 digits + Luhn. Blank = "no change" on edit (it is write-only — the form never holds the stored
 *     SIN), "none" on create.
 *   - Postal code: Canadian (A1A 1A1). DOB: not in the future (today is passed in, so this stays pure).
 *   - Empty optional text → null (clears the field on edit).
 */
import { z } from 'zod';
import type { CreateRepBody, Rep, UpdateRepBody } from './reps.types';

export const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'] as const;
export const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'] as const;
/** Radix Select forbids an empty value — the "not set" sentinel (§13.2). */
export const NONE = '__none__';

/** Luhn check for a 9-digit SIN (spaces/dashes allowed). Mirrors the server's normalizeSin. */
export function isValidSin(input: string): boolean {
  const digits = input.replace(/[\s-]/g, '');
  if (!/^\d{9}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(digits[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

const POSTAL = /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/;

/** Digits only after removing spaces / dashes — the same normalisation the server applies. */
const bankDigits = (v: string) => v.replace(/[\s-]/g, '');

/**
 * Canadian institutions by number — a copy of the server's list (hrm/rep-profile.logic CANADIAN_BANKS), used
 * only to SUGGEST the bank name as HR types. The server derives the same name when the field is left blank.
 */
export const CANADIAN_BANKS: Readonly<Record<string, string>> = {
  '001': 'Bank of Montreal (BMO)',
  '002': 'Scotiabank',
  '003': 'RBC Royal Bank',
  '004': 'TD Canada Trust',
  '006': 'National Bank of Canada',
  '010': 'CIBC',
  '016': 'HSBC Bank Canada',
  '030': 'Canadian Western Bank',
  '039': 'Laurentian Bank',
  '219': 'ATB Financial',
  '540': 'Manulife Bank',
  '614': 'Tangerine',
  '621': 'EQ Bank',
  '815': 'Desjardins',
  '828': 'Central 1 Credit Union',
  '837': 'Meridian Credit Union',
};

/** The suggested bank name for an institution number as typed; null when unknown or incomplete. */
export function bankNameFor(institution: string): string | null {
  return CANADIAN_BANKS[bankDigits(institution)] ?? null;
}

/**
 * The routing number both ways, from institution + transit (mirrors the server): electronic `0IIITTTTT`
 * (direct deposit / EFT) and cheque `TTTTT-III`. Null until both parts are complete.
 */
export function routingNumbers(institution: string, transit: string): { electronic: string; cheque: string } | null {
  const i = bankDigits(institution);
  const t = bankDigits(transit);
  if (!/^\d{3}$/.test(i) || !/^\d{5}$/.test(t)) return null;
  return { electronic: `0${i}${t}`, cheque: `${t}-${i}` };
}

/**
 * @param accountOnFile the rep already has a bank account stored — then a blank account field means "keep it"
 *   (it is write-only, like the SIN).
 */
export function repFormSchema(mode: 'create' | 'edit', today: string, accountOnFile = false) {
  return z
    .object({
      rep_code: z.string().max(50),
      full_name: z.string().trim().min(1, 'Required').max(150),
      external_code: z.string().max(50),
      field_manager_id: z.string().min(1, 'Pick a field manager'),
      // The login that opens this rep's own My Account view (NONE = no login). 2026-11-16
      user_id: z.string(),
      hire_date: z.string().min(1, 'Required'),
      status: z.enum(['active', 'terminated']),
      termination_date: z.string(),
      date_of_birth: z.string().refine((v) => !v || v <= today, 'Date of birth can’t be in the future'),
      // Required for every rep (team request 2026-12-27); the server refuses a rep without them too.
      phone: z
        .string()
        .refine((v) => !!v.trim(), 'Phone number is required')
        .refine((v) => !v.trim() || /^[+\d\s().-]{7,30}$/.test(v), 'Enter a valid phone number'),
      email: z
        .string()
        .refine((v) => !!v.trim(), 'Email address is required')
        .refine((v) => !v.trim() || z.string().email().safeParse(v.trim()).success, 'Enter a valid email'),
      address_street: z.string().max(200),
      address_city: z.string().max(100),
      address_province: z.string(),
      address_postal: z.string().refine((v) => !v || POSTAL.test(v.trim()), 'Use a Canadian postal code, e.g. R3G 0T7'),
      sin: z
        .string()
        .refine((v) => !v.trim() || /^\d{9}$/.test(v.replace(/[\s-]/g, '')), 'A SIN has exactly 9 digits. Spaces or dashes are fine.')
        .refine(
          (v) => !v.trim() || !/^\d{9}$/.test(v.replace(/[\s-]/g, '')) || isValidSin(v),
          'This isn’t a real SIN. Every SIN has a built-in check digit, and this one doesn’t match. Check the card for a typo.',
        ),
      jacket_size: z.string(),
      tshirt_size: z.string(),
      // Banking (2026-11-12): institution 3 digits, transit 5, account 7–12. Blank = not set.
      bank_institution: z.string().refine((v) => !v.trim() || /^\d{3}$/.test(bankDigits(v)), '3 digits, e.g. 001'),
      bank_transit: z.string().refine((v) => !v.trim() || /^\d{5}$/.test(bankDigits(v)), '5 digits, e.g. 12345'),
      bank_account: z.string().refine((v) => !v.trim() || /^\d{7,12}$/.test(bankDigits(v)), '7 to 12 digits'),
      bank_name: z.string().max(120),
      bank_account_holder: z.string().max(120),
    })
    .superRefine((v, ctx) => {
      if (mode === 'create' && !v.rep_code.trim()) {
        ctx.addIssue({ code: 'custom', path: ['rep_code'], message: 'Required. It’s permanent and never reused.' });
      }
      if (v.status === 'terminated' && !v.termination_date) {
        ctx.addIssue({ code: 'custom', path: ['termination_date'], message: 'Required when terminating' });
      }
      // Banking is all-or-nothing: once any part is entered, institution + transit (+ an account, unless one is
      // already on file) are required.
      const anyBank = [v.bank_institution, v.bank_transit, v.bank_account].some((x) => x.trim());
      if (anyBank) {
        if (!v.bank_institution.trim()) ctx.addIssue({ code: 'custom', path: ['bank_institution'], message: 'Required for banking' });
        if (!v.bank_transit.trim()) ctx.addIssue({ code: 'custom', path: ['bank_transit'], message: 'Required for banking' });
        if (!v.bank_account.trim() && !accountOnFile) ctx.addIssue({ code: 'custom', path: ['bank_account'], message: 'Required for banking' });
      }
    });
}

export type RepFormValues = z.infer<ReturnType<typeof repFormSchema>>;

/** The form's starting values — blank for create, the rep's (redacted-as-served) values for edit. */
export function repFormDefaults(rep: Rep | null): RepFormValues {
  const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : '');
  return {
    rep_code: rep?.rep_code ?? '',
    full_name: rep?.full_name ?? '',
    external_code: rep?.external_code ?? '',
    field_manager_id: rep?.field_manager_id ?? '',
    user_id: rep?.user_id ?? NONE,
    hire_date: day(rep?.hire_date),
    status: rep?.status ?? 'active',
    termination_date: day(rep?.termination_date),
    date_of_birth: day(rep?.date_of_birth),
    phone: rep?.phone ?? '',
    email: rep?.email ?? '',
    address_street: rep?.address_street ?? '',
    address_city: rep?.address_city ?? '',
    address_province: rep?.address_province ?? NONE,
    address_postal: rep?.address_postal ?? '',
    sin: '', // write-only: never pre-filled
    jacket_size: rep?.jacket_size ?? NONE,
    tshirt_size: rep?.tshirt_size ?? NONE,
    bank_institution: rep?.banking?.institution_no ?? '',
    bank_transit: rep?.banking?.transit_no ?? '',
    bank_account: '', // write-only: never pre-filled
    bank_name: rep?.banking?.bank_name ?? '',
    bank_account_holder: rep?.banking?.account_holder ?? '',
  };
}

/**
 * Banking for the request body: omitted when untouched and none was on file; `null` (clear) when every field
 * was emptied on a rep that had banking; otherwise the details, with a blank account meaning "keep".
 */
export function bankingBody(v: RepFormValues, hadBanking: boolean) {
  const inst = v.bank_institution.trim();
  const transit = v.bank_transit.trim();
  const account = v.bank_account.trim();
  if (!inst && !transit && !account) return hadBanking ? { banking: null } : {};
  const bankName = v.bank_name.trim();
  const holder = v.bank_account_holder.trim();
  return {
    banking: {
      institution_no: inst,
      transit_no: transit,
      ...(account ? { account_no: account } : {}),
      ...(bankName ? { bank_name: bankName } : {}),
      ...(holder ? { account_holder: holder } : {}),
    },
  };
}

const orNull = (v: string) => (v.trim() ? v.trim() : null);
const pick = (v: string) => (v === NONE || !v ? null : v);

/** The profile part of the body, shared by create and edit. A blank SIN is OMITTED (= keep / none). */
function profileBody(v: RepFormValues) {
  return {
    date_of_birth: v.date_of_birth || null,
    phone: orNull(v.phone),
    email: orNull(v.email),
    address_street: orNull(v.address_street),
    address_city: orNull(v.address_city),
    address_province: pick(v.address_province),
    address_postal: orNull(v.address_postal),
    jacket_size: pick(v.jacket_size),
    tshirt_size: pick(v.tshirt_size),
    ...(v.sin.trim() ? { sin: v.sin.trim() } : {}),
  };
}

export function toCreateBody(v: RepFormValues): CreateRepBody {
  return {
    rep_code: v.rep_code.trim(),
    full_name: v.full_name.trim(),
    field_manager_id: v.field_manager_id,
    hire_date: v.hire_date,
    ...(v.external_code.trim() ? { external_code: v.external_code.trim() } : {}),
    ...(pick(v.user_id) ? { user_id: pick(v.user_id) } : {}),
    ...profileBody(v),
    ...bankingBody(v, false),
  } as CreateRepBody;
}

/** @param hadBanking the rep had banking on file — emptying every banking field then CLEARS it. */
export function toUpdateBody(v: RepFormValues, hadBanking = false): UpdateRepBody {
  return {
    full_name: v.full_name.trim(),
    external_code: v.external_code.trim(),
    field_manager_id: v.field_manager_id,
    hire_date: v.hire_date,
    // null unlinks the login (the server allows it on edit).
    user_id: pick(v.user_id),
    status: v.status,
    ...(v.status === 'terminated' ? { termination_date: v.termination_date } : {}),
    ...profileBody(v),
    ...bankingBody(v, hadBanking),
  } as UpdateRepBody;
}

/**
 * Options for the rep form's "Linked login" picker: None, then active logins not already linked to ANOTHER rep.
 * The rep's current login is always kept, even if inactive or missing from the list. 2026-11-16
 */
export function loginOptions(
  users: { id: string; full_name: string; email: string; status: string }[],
  linked: Map<string, { id: string }>,
  editing?: { id: string; user_id?: string | null } | null,
): { value: string; label: string }[] {
  const opts = users
    .filter((u) => u.status === 'active' || u.id === editing?.user_id)
    .filter((u) => {
      const owner = linked.get(u.id);
      return !owner || owner.id === editing?.id;
    })
    .map((u) => ({ value: u.id, label: `${u.full_name} (${u.email})` }));
  if (editing?.user_id && !opts.some((o) => o.value === editing.user_id)) {
    opts.unshift({ value: editing.user_id, label: 'Current login' });
  }
  return [{ value: NONE, label: 'None' }, ...opts];
}
