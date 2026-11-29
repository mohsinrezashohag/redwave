/**
 * CompleteMissingModal — finish what an import left on a stand-in (2026-11-30, Naimur: "import it anyway, we'll
 * fix it by hand"). Only the details the SERVER says are missing (`sale.missing_details`) are shown:
 *  - Rep: the sale is on the system Unassigned rep (it is not paid until a real rep is set);
 *  - Client + products: the sale is on the Unassigned client (the products load for the client chosen);
 *  - Products: the import left a product off;
 *  - Sale date: the import could not read it (today's date was used; it decides the pay period);
 *  - Customer: the name was missing.
 * The server re-checks every rule (POST /v1/sales/:id/complete-missing, sales:edit) and removes the warnings it
 * settles. The UI decides nothing. Tokens only.
 */
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Banner, Button, DatePicker, FormField, Input, Modal, ModalClose, MultiSelect, Select, useToast } from '../../../components/ui';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { productTypeLabel } from '../../../lib/format/productType';
import { joinDistinct } from '../../../lib/format/text';
import { useClientProducts, useClients, useReps } from '../api/useSales';
import { useCompleteMissing } from '../api/useSaleEdits';
import styles from './SaleDetailView.module.css';
import type { CompleteSaleBody, Sale } from '../sales.types';

export function CompleteMissingModal({ sale, open, onClose }: { sale: Sale; open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const complete = useCompleteMissing();
  const missing = sale.missing_details;

  const [repId, setRepId] = useState('');
  const [clientId, setClientId] = useState('');
  const [productIds, setProductIds] = useState<string[]>([]);
  const [saleDate, setSaleDate] = useState('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  // A modal whose form outlives it resets on open (§13.2).
  useEffect(() => {
    if (!open) return;
    setRepId('');
    setClientId('');
    setProductIds(missing?.client ? [] : sale.sale_items.map((i) => i.product_id));
    setSaleDate('');
    setFirst('');
    setLast('');
    setProblem(null);
  }, [open, missing?.client, sale.sale_items]);

  const reps = useReps(open && !!missing?.rep);
  const clients = useClients(open && !!missing?.client);
  const productClient = missing?.client ? clientId || undefined : sale.client_id;
  const products = useClientProducts(productClient, open && !!missing?.products);

  const body: CompleteSaleBody = {
    ...(missing?.rep && repId ? { rep_id: repId } : {}),
    ...(missing?.client && clientId ? { client_id: clientId, product_ids: productIds } : {}),
    ...(!missing?.client && missing?.products && productsChanged(sale, productIds) ? { product_ids: productIds } : {}),
    ...(missing?.sale_date && saleDate ? { sale_date: saleDate } : {}),
    ...(missing?.customer && (first.trim() || last.trim())
      ? { customer_first_name: first.trim(), customer_last_name: last.trim() }
      : {}),
  };
  const dirty = Object.keys(body).length > 0;

  const onSubmit = () => {
    if (!dirty) {
      setProblem('Fill in at least one missing detail.');
      return;
    }
    if (missing?.client && clientId && productIds.length === 0) {
      setProblem('Choose the products of the sale for this client.');
      return;
    }
    setProblem(null);
    complete.mutate(
      { id: sale.id, body },
      {
        onSuccess: (updated) => {
          toast({ title: 'Details completed', description: updated.sale_code, tone: 'success' });
          onClose();
        },
        onError,
      },
    );
  };

  if (!missing) return null;
  const busy = complete.isPending;

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Complete missing details"
      size="lg"
      dirty={dirty && !busy}
      footer={
        <div className={styles.completeFooter}>
          <ModalClose asChild>
            <Button variant="secondary" type="button" disabled={busy}>
              Cancel
            </Button>
          </ModalClose>
          <Button variant="primary" type="button" leftIcon={<Check size={16} />} loading={busy} disabled={busy} onClick={onSubmit}>
            Save
          </Button>
        </div>
      }
    >
      <div className={styles.completeForm}>
        <p className={styles.muted}>
          The import could not fill these in. Leave a field blank to complete it later; its warning stays on the sale until then.
        </p>
        {problem && (
          <Banner tone="danger" title="Not saved">
            {problem}
          </Banner>
        )}

        {missing.rep && (
          <FormField label="Rep" help="This sale is on Unassigned. It is not paid until you choose the rep who made it.">
            <Select
              placeholder="Select a rep"
              options={(reps.data ?? []).map((r) => ({ value: r.id, label: `${r.full_name} (${r.rep_code})` }))}
              value={repId || undefined}
              onValueChange={setRepId}
              aria-label="Rep"
            />
          </FormField>
        )}

        {missing.client && (
          <FormField label="Client" help="This sale is on Unassigned client. Choose the client, then its products.">
            <Select
              placeholder="Select a client"
              options={(clients.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
              value={clientId || undefined}
              onValueChange={(v) => {
                setClientId(v);
                setProductIds([]); // products belong to the client
              }}
              aria-label="Client"
            />
          </FormField>
        )}

        {missing.products && (
          <FormField label="Products" help={missing.client && !clientId ? 'Select a client first.' : 'The products sold on this sale.'}>
            <MultiSelect
              placeholder={productClient ? 'Add product' : 'Select a client first'}
              options={(products.data ?? []).map((p) => ({
                value: p.id,
                label: joinDistinct([p.name, productTypeLabel(p.product_type)]),
              }))}
              value={productIds}
              onChange={setProductIds}
            />
          </FormField>
        )}

        {missing.sale_date && (
          <FormField label="Sale date" help="The import used today's date. The sale date decides the pay period.">
            <DatePicker value={saleDate} onChange={setSaleDate} aria-label="Sale date" />
          </FormField>
        )}

        {missing.customer && (
          <div className={styles.completePair}>
            <FormField label="Customer first name">
              <Input value={first} onChange={(e) => setFirst(e.target.value)} placeholder="Jane" />
            </FormField>
            <FormField label="Customer last name">
              <Input value={last} onChange={(e) => setLast(e.target.value)} placeholder="Doe" />
            </FormField>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** True when the chosen products differ from the sale's current ones. */
function productsChanged(sale: Sale, ids: string[]): boolean {
  const current = sale.sale_items.map((i) => i.product_id).sort();
  const next = [...ids].sort();
  return current.length !== next.length || current.some((id, i) => id !== next[i]);
}
