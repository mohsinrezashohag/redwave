/**
 * Sale type (2026-12-23): the dropdown that replaced the "Greenfield request" switch. Regular is the
 * default and the top option. Only Greenfield changes the rep pay (the server derives `is_greenfield`
 * from it, CLAUDE §3 #9); the others are labels. Mirrors backend `sales/sale-type.logic.ts`.
 */
import type { Sale } from './sales.types';

export type SaleType = Sale['sale_type'];

export const SALE_TYPE_OPTIONS: { value: SaleType; label: string }[] = [
  { value: 'regular', label: 'Regular' },
  { value: 'greenfield', label: 'Greenfield' },
  { value: 'mdu', label: 'MDU' },
  { value: 'fttn', label: 'FTTN' },
  { value: 'walleye', label: 'Walleye' },
  { value: 'drop_permit', label: 'Drop permit' },
];

export function saleTypeLabel(type: SaleType | null | undefined): string {
  return SALE_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? 'Regular';
}
