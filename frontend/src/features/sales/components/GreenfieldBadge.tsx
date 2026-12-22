/**
 * Sale type indicator: a GREEN badge for Greenfield (the one type that changes the rep pay, #9), a muted
 * badge with the type's name otherwise, so it reads at a glance on the sales list and the detail page.
 */
import { Badge } from '../../../components/ui';
import { saleTypeLabel, type SaleType } from '../saleType';

export function SaleTypeBadge({ type }: { type: SaleType }) {
  return <Badge tone={type === 'greenfield' ? 'success' : 'muted'}>{saleTypeLabel(type)}</Badge>;
}
