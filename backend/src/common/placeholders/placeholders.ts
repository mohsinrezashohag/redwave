/**
 * System placeholders for imported sales that miss a required value (2026-11-30, Naimur: "import it anyway,
 * we'll fix it by hand"). The database requires every sale to have a rep and a client, so a row with an
 * unknown one is imported against one of these, flagged with a warning, and corrected on the sale later.
 *
 * - The UNASSIGNED rep is never a person: it is never paid (commission reports leave it out) and never ranked.
 *   Its code is reserved for good, like every rep code (#11).
 * - The UNASSIGNED client has no products and no billing rates, so it is never billed.
 * Both are created by the bootstrap seed and hidden from pickers and lists.
 */
export const UNASSIGNED_REP_CODE = 'UNASSIGNED';
export const UNASSIGNED_REP_NAME = 'Unassigned';
export const UNASSIGNED_CLIENT_CODE = 'UNASSIGNED';
export const UNASSIGNED_CLIENT_NAME = 'Unassigned client';

/** A Prisma where-fragment that leaves the placeholder rep out (pay, ranking, pickers). */
export const NOT_UNASSIGNED_REP = { NOT: { rep_code: UNASSIGNED_REP_CODE } } as const;
