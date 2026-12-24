/**
 * SaleTypeControl — the sale type of one sale, changeable by an approver (sales:approve: the rep's manager,
 * Admin, Super Admin) while the sale is not yet paid (2026-12-25: managers set FTTN, MDU... when they
 * validate). Everyone else sees the badge. Only Greenfield changes the rep pay (#9); the server derives it
 * and is the real gate (POST /v1/sales/:id/greenfield, roster-scoped).
 */
import { Select, useToast } from '../../../components/ui';
import { useCan } from '../../../auth/useCan';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { useSetGreenfield } from '../api/useSaleMutations';
import { SALE_TYPE_OPTIONS, saleTypeLabel, type SaleType } from '../saleType';
import type { Sale } from '../sales.types';
import { SaleTypeBadge } from './GreenfieldBadge';

export function SaleTypeControl({ sale }: { sale: Pick<Sale, 'id' | 'sale_code' | 'status' | 'sale_type'> }) {
  const canApprove = useCan('sales:approve');
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const setType = useSetGreenfield();

  const editable = canApprove && (sale.status === 'entered' || sale.status === 'validated');
  if (!editable) return <SaleTypeBadge type={sale.sale_type} />;

  const onChange = (next: string) => {
    if (next === sale.sale_type) return;
    setType.mutate(
      { id: sale.id, body: { sale_type: next as SaleType } },
      {
        onSuccess: () => toast({ title: `Sale ${sale.sale_code} is now ${saleTypeLabel(next as SaleType)}`, tone: 'success' }),
        onError,
      },
    );
  };

  return (
    <Select
      options={SALE_TYPE_OPTIONS}
      value={sale.sale_type}
      onValueChange={onChange}
      disabled={setType.isPending}
      aria-label={`Sale type for ${sale.sale_code}`}
    />
  );
}
