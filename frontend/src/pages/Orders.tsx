import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { DataTable } from '../design-system/components/DataTable';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { Tabs, TabItem } from '../design-system/components/Tabs';
import { Drawer } from '../design-system/components/Drawer';
import { Modal } from '../design-system/components/Modal';
import { Input } from '../design-system/components/Input';
import { Select } from '../design-system/components/Select';
import { Card, CardHeader, CardBody } from '../design-system/components/Card';
import { Plus, CheckCircle2, Truck, PackageCheck, XCircle, Edit3, Trash2, Download, Sparkles, BellRing, Zap } from 'lucide-react';
import { downloadCSV } from '../utils/exportData';
import { Column } from '../design-system/components/Table';
import { useSearchParams } from 'react-router-dom';
import {
  analyticsApi,
  BackendInventoryItem,
  BackendPurchaseOrder,
  BackendSupplier,
  inventoryApi,
  ordersApi,
  OverdueWatchdogReport,
  SmartPORecommendation,
  suppliersApi,
} from '../services/api';
import { useAuthStore } from '../store/authStore';
import { ROLE_LABELS } from '../utils/permissions';
import toast from 'react-hot-toast';

const STATUS_DISPLAY: Record<string, { label: string; variant: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }> = {
  pending: { label: 'Pending', variant: 'warning' },
  approved: { label: 'Approved', variant: 'info' },
  'in-transit': { label: 'In Transit', variant: 'info' },
  delivered: { label: 'Delivered', variant: 'success' },
  delayed: { label: 'Delayed', variant: 'danger' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

export const Orders: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { user, can } = useAuthStore();
  const [orders, setOrders] = useState<BackendPurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<BackendSupplier[]>([]);
  const [inventoryItems, setInventoryItems] = useState<BackendInventoryItem[]>([]);
  const [smartRecs, setSmartRecs] = useState<SmartPORecommendation[]>([]);
  const [watchdog, setWatchdog] = useState<OverdueWatchdogReport | null>(null);
  const [runningAutoDraft, setRunningAutoDraft] = useState(false);
  const [runningWatchdog, setRunningWatchdog] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('All');
  const [selectedOrder, setSelectedOrder] = useState<BackendPurchaseOrder | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(searchParams.get('action') === 'new');
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editPoData, setEditPoData] = useState({
    supplier_id: '',
    inventory_item_id: '',
    item_description: '',
    quantity: 100,
    unit_price: 850,
    payment_terms: 'Net 30',
    expected_delivery_date: '',
  });
  const [loading, setLoading] = useState(true);

  const [newPoData, setNewPoData] = useState({
    supplier_id: '',
    inventory_item_id: '',
    item_description: '',
    quantity: 100,
    unit_price: 850,
    payment_terms: 'Net 30',
  });

  const canCreate = can('orders:create');
  const canApprove = can('orders:approve');
  const canReceive = can('orders:receive');
  const canCancel = can('orders:cancel');
  const canDeletePO = (po: BackendPurchaseOrder) =>
    user?.role === 'admin' || (user?.role === 'procurement_manager' && po.status !== 'delivered');
  const canEditPO = (po: BackendPurchaseOrder) =>
    po.status !== 'delivered' &&
    (user?.role === 'admin' ||
      user?.role === 'procurement_manager' ||
      (user?.role === 'warehouse_staff' && po.status === 'pending'));

  const fetchOrders = useCallback(async () => {
    try {
      const [poList, supList, invRes, smartRes, watchdogRes] = await Promise.all([
        ordersApi.list(),
        suppliersApi.list(),
        inventoryApi.list(),
        ordersApi.smartRecommendations().catch(() => ({ recommendations: [], ml_training_samples: 0 })),
        analyticsApi.overdueWatchdog().catch(() => null),
      ]);
      setOrders(poList);
      setSuppliers(supList);
      setInventoryItems(invRes.items);
      setSmartRecs(smartRes.recommendations || []);
      setWatchdog(watchdogRes);

      const poParam = searchParams.get('po');
      if (poParam) {
        const match = poList.find((o) => o.po_number === poParam);
        if (match) {
          setSelectedOrder(match);
          setIsDrawerOpen(true);
        }
      }

      setNewPoData((prev) => ({
        ...prev,
        supplier_id: prev.supplier_id || (supList[0] ? String(supList[0].id) : ''),
        inventory_item_id: prev.inventory_item_id || (invRes.items[0] ? String(invRes.items[0].id) : ''),
        item_description: prev.item_description || (invRes.items[0]?.name ?? 'Industrial Supply Lot'),
        unit_price: prev.unit_price || (invRes.items[0]?.unit_cost ?? 850),
      }));
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to load purchase orders');
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const tabs: TabItem[] = [
    { id: 'All', label: 'All Orders', count: orders.length },
    { id: 'pending', label: 'Pending', count: orders.filter((o) => o.status === 'pending').length },
    { id: 'approved', label: 'Approved', count: orders.filter((o) => o.status === 'approved').length },
    { id: 'in-transit', label: 'In Transit', count: orders.filter((o) => o.status === 'in-transit').length },
    { id: 'delivered', label: 'Delivered', count: orders.filter((o) => o.status === 'delivered').length },
    { id: 'delayed', label: 'Delayed', count: orders.filter((o) => o.status === 'delayed').length },
  ];

  const filteredOrders = useMemo(() => {
    if (activeTab === 'All') return orders;
    return orders.filter((o) => o.status === activeTab);
  }, [orders, activeTab]);

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const inv = inventoryItems.find((i) => String(i.id) === newPoData.inventory_item_id);
      const created = await ordersApi.create({
        supplier_id: Number(newPoData.supplier_id),
        inventory_item_id: newPoData.inventory_item_id ? Number(newPoData.inventory_item_id) : null,
        commodity: inv?.category || 'Raw Material',
        item_description: newPoData.item_description,
        quantity: Number(newPoData.quantity),
        unit: inv?.unit || 'MT',
        unit_price: Number(newPoData.unit_price),
        payment_terms: newPoData.payment_terms,
      });
      toast.success(`Created ${created.po_number} (Status: Pending Approval)`);
      setIsCreateModalOpen(false);
      await fetchOrders();
      setSelectedOrder(created);
      setIsDrawerOpen(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to create PO');
    }
  };

  const handleLifecycleAction = async (
    action: 'approve' | 'dispatch' | 'receive' | 'cancel',
    po: BackendPurchaseOrder,
  ) => {
    try {
      let updated: BackendPurchaseOrder;
      if (action === 'approve') updated = await ordersApi.approve(po.id);
      else if (action === 'dispatch') updated = await ordersApi.dispatch(po.id);
      else if (action === 'receive') updated = await ordersApi.receive(po.id);
      else updated = await ordersApi.cancel(po.id);

      const msgs = {
        approve: `Approved ${updated.po_number}`,
        dispatch: `Dispatched ${updated.po_number} (In Transit)`,
        receive: `Goods Received (GRN) for ${updated.po_number} — warehouse stock updated!`,
        cancel: `Cancelled ${updated.po_number}`,
      };
      toast.success(msgs[action]);
      setSelectedOrder(updated);
      await fetchOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || `Action '${action}' denied`);
    }
  };

  const handleAutoDraftSmart = async (skus?: string[]) => {
    setRunningAutoDraft(true);
    try {
      const res = await ordersApi.autoDraftSmart(skus);
      if (res.created_count > 0) {
        toast.success(`Auto-drafted ${res.created_count} Smart PO(s) using Prophet + ML Risk`);
      } else {
        toast.success('All flagged SKUs already have open Draft POs ready for approval');
      }
      await fetchOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Smart auto-draft failed');
    } finally {
      setRunningAutoDraft(false);
    }
  };

  const handleRunWatchdog = async () => {
    setRunningWatchdog(true);
    try {
      const res = await analyticsApi.executeOverdueWatchdog();
      setWatchdog(res);
      const { refill_pos_created, customers_notified, pos_marked_delayed } = res.actions_taken;
      toast.success(
        `Watchdog complete: ${pos_marked_delayed.length} overdue marked, ${refill_pos_created.length} refill PO(s) drafted, ${customers_notified.length} customer(s) notified`,
      );
      await fetchOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Watchdog execution failed');
    } finally {
      setRunningWatchdog(false);
    }
  };

  const openEditModal = (po: BackendPurchaseOrder) => {
    setEditPoData({
      supplier_id: String(po.supplier_id),
      inventory_item_id: po.inventory_item_id ? String(po.inventory_item_id) : '',
      item_description: po.item_description,
      quantity: po.quantity,
      unit_price: po.unit_price,
      payment_terms: po.payment_terms,
      expected_delivery_date: po.expected_delivery_date || '',
    });
    setIsEditModalOpen(true);
  };

  const handleEditPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    try {
      const updated = await ordersApi.update(selectedOrder.id, {
        supplier_id: Number(editPoData.supplier_id),
        inventory_item_id: editPoData.inventory_item_id ? Number(editPoData.inventory_item_id) : null,
        item_description: editPoData.item_description,
        quantity: Number(editPoData.quantity),
        unit_price: Number(editPoData.unit_price),
        payment_terms: editPoData.payment_terms,
        expected_delivery_date: editPoData.expected_delivery_date || undefined,
      });
      toast.success(`Updated ${updated.po_number}`);
      setIsEditModalOpen(false);
      setSelectedOrder(updated);
      await fetchOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to update PO');
    }
  };

  const handleDeletePo = async (po: BackendPurchaseOrder) => {
    try {
      await ordersApi.remove(po.id);
      toast.success(`Deleted ${po.po_number}`);
      setIsDrawerOpen(false);
      setSelectedOrder(null);
      await fetchOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to delete PO');
    }
  };

  const columns: Column<BackendPurchaseOrder>[] = [
    {
      key: 'po_number',
      header: 'Order ID',
      sortable: true,
      render: (o) => <span className="font-mono text-accent-primary font-medium">{o.po_number}</span>,
    },
    {
      key: 'supplier_name',
      header: 'Vendor Name',
      sortable: true,
      render: (o) => <span className="font-medium text-text-primary">{o.supplier_name}</span>,
    },
    {
      key: 'item_description',
      header: 'Linked SKU / Item',
      sortable: true,
      render: (o) => (
        <div>
          <span className="text-text-primary block truncate max-w-[220px]">{o.item_description}</span>
          {o.sku && <span className="text-[11px] font-mono text-text-tertiary">{o.sku}</span>}
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Quantity',
      align: 'right',
      sortable: true,
      render: (o) => <span className="tabular-nums">{o.quantity.toLocaleString()} {o.unit}</span>,
    },
    {
      key: 'total_amount',
      header: 'Total Value',
      align: 'right',
      sortable: true,
      render: (o) => <span className="tabular-nums font-semibold">${o.total_amount.toLocaleString()}</span>,
    },
    {
      key: 'created_by',
      header: 'Requested By',
      sortable: true,
      render: (o) => <span className="text-[12px] text-text-secondary">{o.created_by || 'System'}</span>,
    },
    {
      key: 'expected_delivery_date',
      header: 'ETA',
      sortable: true,
      render: (o) => <span className="tabular-nums text-text-secondary">{o.expected_delivery_date || '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      sortable: true,
      render: (o) => {
        const meta = STATUS_DISPLAY[o.status] || { label: o.status, variant: 'neutral' as const };
        return (
          <div className="flex items-center justify-center gap-[6px]">
            <Badge variant={meta.variant} size="sm" dot>{meta.label}</Badge>
            {o.status === 'pending' && canApprove && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleLifecycleAction('approve', o);
                }}
                className="px-[8px] py-[2px] rounded-[5px] bg-accent-primary text-white text-[11px] font-medium hover:opacity-90 cursor-pointer"
              >
                Approve
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-[20px]">
      <PageHeader
        title="Purchase Orders & Goods Receipt (GRN)"
        description="Industry PO workflow: Draft → Manager Approval → In-Transit → Warehouse GRN Auto-Restock."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Purchase Orders' }]}
        actions={
          <div className="flex items-center gap-[8px]">
            <Button
              variant="secondary"
              size="sm"
              icon={<Download size={14} />}
              onClick={() => {
                downloadCSV(
                  'smartprocure_purchase_orders.csv',
                  filteredOrders.map((o) => ({
                    PO_Number: o.po_number,
                    Supplier: o.supplier_name,
                    SKU: o.sku || '',
                    Description: o.item_description,
                    Quantity: o.quantity,
                    Unit: o.unit,
                    Unit_Price_USD: o.unit_price,
                    Total_Amount_USD: o.total_amount,
                    Status: o.status,
                    Requested_By: o.created_by,
                    Approved_By: o.approved_by || '',
                    Received_By: o.received_by || '',
                  })),
                );
                toast.success('Purchase Orders CSV downloaded');
              }}
            >
              Export CSV
            </Button>
            {canCreate && (
              <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setIsCreateModalOpen(true)}>
                Create PO
              </Button>
            )}
          </div>
        }
      />

      {/* CLOSED-LOOP SMART PO DRAFTS & OVERDUE WATCHDOG */}
      {(smartRecs.length > 0 || (watchdog && (watchdog.overdue_purchase_orders.length > 0 || watchdog.overdue_sales_orders.length > 0))) && (
        <Card>
          <CardHeader
            title="Closed-Loop Smart Auto-Reorder & Overdue Watchdog (ML + Prophet)"
            description="Combines low stock, Prophet price spikes, KMeans supplier risk, and Random Forest delivery delay predictions."
            action={
              <div className="flex flex-wrap items-center gap-[8px]">
                {canCreate && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<BellRing size={14} />}
                    loading={runningWatchdog}
                    onClick={handleRunWatchdog}
                  >
                    Notify Customers &amp; Refill Overdue ({(watchdog?.overdue_purchase_orders.length || 0) + (watchdog?.overdue_sales_orders.length || 0)})
                  </Button>
                )}
                {canCreate && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Sparkles size={14} />}
                    loading={runningAutoDraft}
                    onClick={() => handleAutoDraftSmart()}
                  >
                    Auto-Draft Smart POs
                  </Button>
                )}
              </div>
            }
          />
          <CardBody className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[12px]">
            {smartRecs.slice(0, 6).map((rec) => {
              const matchedOpen = rec.existing_open_po_id
                ? orders.find((o) => o.id === rec.existing_open_po_id)
                : undefined;
              return (
                <div
                  key={rec.sku}
                  className="p-[12px] rounded-[10px] border border-border-default bg-subtle/50 flex flex-col justify-between gap-[10px]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="font-mono text-[12px] font-semibold text-accent-primary">{rec.sku}</span>
                      <Badge
                        variant={rec.priority === 'Critical' ? 'danger' : rec.priority === 'High' ? 'warning' : 'info'}
                        size="sm"
                      >
                        {rec.priority}
                      </Badge>
                    </div>
                    <div className="text-[13px] font-semibold text-text-primary mt-[2px]">{rec.name}</div>
                    <div className="text-[11px] text-text-secondary mt-[4px]">{rec.reason}</div>
                    <div className="mt-[8px] space-y-[3px] text-[11px] text-text-secondary">
                      <div className="flex justify-between">
                        <span>Best Supplier ({rec.supplier_risk_tier}):</span>
                        <strong className="text-text-primary">{rec.recommended_supplier_name}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Prophet 90d Price / Delay Odds:</span>
                        <span className="font-mono">
                          {rec.prophet_change_pct >= 0 ? `+${rec.prophet_change_pct}%` : `${rec.prophet_change_pct}%`} • ML {rec.ml_delay_probability}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Suggested Reorder Qty:</span>
                        <strong className="tabular-nums text-text-primary">
                          {rec.recommended_qty} {rec.unit} (${rec.estimated_total.toLocaleString()})
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="pt-[8px] border-t border-border-default flex items-center justify-between gap-[8px]">
                    {matchedOpen && matchedOpen.status === 'pending' && canApprove ? (
                      <>
                        <span className="text-[11px] font-mono text-text-tertiary">{matchedOpen.po_number} Draft</span>
                        <Button
                          variant="primary"
                          size="sm"
                          icon={<Zap size={12} />}
                          onClick={() => handleLifecycleAction('approve', matchedOpen)}
                        >
                          1-Click Approve
                        </Button>
                      </>
                    ) : rec.existing_open_po ? (
                      <span className="text-[11px] text-semantic-success font-medium">
                        Active {rec.existing_open_po} ({rec.existing_open_po_status})
                      </span>
                    ) : canCreate ? (
                      <>
                        <span className="text-[11px] text-text-tertiary">No active PO</span>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<Sparkles size={12} />}
                          onClick={() => handleAutoDraftSmart([rec.sku])}
                        >
                          Generate Draft
                        </Button>
                      </>
                    ) : (
                      <span className="text-[11px] text-text-tertiary">Read-only</span>
                    )}
                  </div>
                </div>
              );
            })}
          </CardBody>
        </Card>
      )}

      <Tabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />

      {loading ? (
        <div className="p-[40px] text-center text-text-secondary bg-white border border-border-default rounded-[12px]">
          Loading purchase orders...
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filteredOrders}
          keyExtractor={(o) => String(o.id)}
          searchableKey="po_number"
          searchPlaceholder="Search by PO number..."
          onRowClick={(o) => {
            setSelectedOrder(o);
            setIsDrawerOpen(true);
          }}
          pageSize={12}
        />
      )}

      {/* ORDER DETAIL DRAWER */}
      <Drawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        title={selectedOrder ? `Purchase Order ${selectedOrder.po_number}` : 'Order Details'}
        description={selectedOrder ? `${selectedOrder.supplier_name} • Ordered ${selectedOrder.order_date || ''}` : ''}
        footer={
          <Button variant="secondary" onClick={() => setIsDrawerOpen(false)}>
            Close
          </Button>
        }
      >
        {selectedOrder && (
          <div className="space-y-[20px]">
            <div className="p-[16px] bg-subtle border border-border-default rounded-[10px] flex items-center justify-between">
              <div>
                <span className="text-[12px] text-text-tertiary">Workflow Status</span>
                <div className="mt-[4px]">
                  <Badge variant={STATUS_DISPLAY[selectedOrder.status]?.variant || 'neutral'} size="md" dot>
                    {STATUS_DISPLAY[selectedOrder.status]?.label || selectedOrder.status}
                  </Badge>
                </div>
              </div>
              <div className="text-right">
                <span className="text-[12px] text-text-tertiary">Total Order Value</span>
                <div className="text-[18px] font-semibold text-text-primary tabular-nums mt-[2px]">
                  ${selectedOrder.total_amount.toLocaleString()}
                </div>
              </div>
            </div>

            {/* RBAC Lifecycle Actions */}
            <div className="p-[14px] bg-white border border-border-default rounded-[10px] space-y-[10px]">
              <span className="text-[12px] font-semibold text-text-primary uppercase tracking-wider block">
                Role-Authorized Actions
              </span>
              <div className="flex flex-wrap gap-[8px]">
                {selectedOrder.status === 'pending' && canApprove && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<CheckCircle2 size={14} />}
                    onClick={() => handleLifecycleAction('approve', selectedOrder)}
                  >
                    Approve PO
                  </Button>
                )}
                {selectedOrder.status === 'approved' && canApprove && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Truck size={14} />}
                    onClick={() => handleLifecycleAction('dispatch', selectedOrder)}
                  >
                    Mark In-Transit
                  </Button>
                )}
                {['approved', 'in-transit', 'delayed'].includes(selectedOrder.status) && canReceive && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<PackageCheck size={14} />}
                    onClick={() => handleLifecycleAction('receive', selectedOrder)}
                  >
                    Receive Goods (GRN)
                  </Button>
                )}
                {canEditPO(selectedOrder) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Edit3 size={14} />}
                    onClick={() => openEditModal(selectedOrder)}
                  >
                    Edit PO
                  </Button>
                )}
                {!['delivered', 'cancelled'].includes(selectedOrder.status) && canCancel && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="text-semantic-danger border-rose-200 hover:bg-semantic-danger-bg"
                    icon={<XCircle size={14} />}
                    onClick={() => handleLifecycleAction('cancel', selectedOrder)}
                  >
                    Cancel PO
                  </Button>
                )}
                {canDeletePO(selectedOrder) && (
                  <Button
                    variant="danger"
                    size="sm"
                    icon={<Trash2 size={14} />}
                    onClick={() => handleDeletePo(selectedOrder)}
                  >
                    Delete PO
                  </Button>
                )}
                {!canApprove && !canReceive && !canCancel && !canEditPO(selectedOrder) && !canDeletePO(selectedOrder) && (
                  <span className="text-[12px] text-text-tertiary">
                    Your current role has read-only access to Purchase Orders.
                  </span>
                )}
              </div>
            </div>

            <div className="border border-border-default rounded-[8px] overflow-hidden text-[13px]">
              <table className="w-full text-left">
                <thead className="bg-subtle/60 border-b border-border-default text-text-secondary text-[12px]">
                  <tr>
                    <th className="p-[10px] px-[14px]">Material</th>
                    <th className="p-[10px] text-right">Qty</th>
                    <th className="p-[10px] text-right">Unit Price</th>
                    <th className="p-[10px] px-[14px] text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-[12px] px-[14px]">
                      <div className="font-medium text-text-primary">{selectedOrder.item_description}</div>
                      {selectedOrder.sku && (
                        <div className="text-[11px] font-mono text-text-tertiary">Linked SKU: {selectedOrder.sku}</div>
                      )}
                    </td>
                    <td className="p-[12px] text-right tabular-nums">
                      {selectedOrder.quantity} {selectedOrder.unit}
                    </td>
                    <td className="p-[12px] text-right tabular-nums">${selectedOrder.unit_price}</td>
                    <td className="p-[12px] px-[14px] text-right tabular-nums font-semibold">
                      ${selectedOrder.total_amount.toLocaleString()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="space-y-[8px] text-[12px] p-[14px] bg-subtle rounded-[8px] border border-border-default">
              <div className="flex justify-between">
                <span className="text-text-tertiary">Created By</span>
                <span className="font-medium text-text-primary">{selectedOrder.created_by || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Approved By</span>
                <span className="font-medium text-text-primary">{selectedOrder.approved_by || 'Pending'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Received By (GRN)</span>
                <span className="font-medium text-text-primary">{selectedOrder.received_by || 'Not received'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Payment Terms</span>
                <span className="font-medium text-text-primary">{selectedOrder.payment_terms}</span>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* CREATE PO MODAL */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title="Create Purchase Order"
        description="Select a material or low-stock alert to auto-fill supplier, pricing, and quantity."
      >
        <form onSubmit={handleCreatePo} className="space-y-[14px]">
          {/* 1-Click Low-Stock Quick Fill */}
          {inventoryItems.some((i) => i.status === 'Critical' || i.status === 'Low Stock') && (
            <div className="p-[10px] rounded-[8px] bg-amber-50 border border-amber-200 space-y-[6px]">
              <div className="text-[11px] font-semibold text-amber-900 uppercase tracking-wider">
                Quick Restock (Low / Critical Stock)
              </div>
              <div className="flex flex-wrap gap-[6px]">
                {inventoryItems
                  .filter((i) => i.status === 'Critical' || i.status === 'Low Stock')
                  .map((item) => {
                    const recQty = Math.max(25, Math.round(item.max_capacity * 0.8 - item.current_stock));
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          setNewPoData({
                            supplier_id: item.supplier_id ? String(item.supplier_id) : newPoData.supplier_id,
                            inventory_item_id: String(item.id),
                            item_description: item.name,
                            quantity: recQty,
                            unit_price: item.unit_cost,
                            payment_terms: newPoData.payment_terms,
                          })
                        }
                        className="px-[8px] py-[4px] rounded-[6px] bg-white border border-amber-300 text-[11px] font-medium text-amber-900 hover:bg-amber-100 cursor-pointer transition-colors"
                      >
                        {item.sku} — {item.name} ({item.current_stock}/{item.reorder_level} {item.unit})
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          <Select
            label="1. Select Material / Inventory SKU"
            value={newPoData.inventory_item_id}
            onChange={(e) => {
              const inv = inventoryItems.find((i) => String(i.id) === e.target.value);
              const recQty = inv ? Math.max(25, Math.round(inv.max_capacity * 0.8 - inv.current_stock)) : newPoData.quantity;
              setNewPoData({
                ...newPoData,
                inventory_item_id: e.target.value,
                supplier_id: inv?.supplier_id ? String(inv.supplier_id) : newPoData.supplier_id,
                item_description: inv ? inv.name : newPoData.item_description,
                quantity: recQty,
                unit_price: inv ? inv.unit_cost : newPoData.unit_price,
              });
            }}
            options={[
              { label: 'Custom / Non-Inventory Purchase', value: '' },
              ...inventoryItems.map((i) => ({
                label: `${i.sku} — ${i.name} (In Stock: ${i.current_stock} ${i.unit})`,
                value: String(i.id),
              })),
            ]}
          />

          <Select
            label="2. Supplier"
            value={newPoData.supplier_id}
            onChange={(e) => setNewPoData({ ...newPoData, supplier_id: e.target.value })}
            options={suppliers.map((s) => ({
              label: `${s.name} — ${s.country} (${s.lead_time_days}d lead)`,
              value: String(s.id),
            }))}
          />

          <Input
            label="3. Line Item Description"
            required
            value={newPoData.item_description}
            onChange={(e) => setNewPoData({ ...newPoData, item_description: e.target.value })}
          />

          <div className="grid grid-cols-3 gap-[10px]">
            <Input
              label="Quantity"
              type="number"
              required
              value={newPoData.quantity}
              onChange={(e) => setNewPoData({ ...newPoData, quantity: Number(e.target.value) })}
            />
            <Input
              label="Unit Price ($)"
              type="number"
              required
              value={newPoData.unit_price}
              onChange={(e) => setNewPoData({ ...newPoData, unit_price: Number(e.target.value) })}
            />
            <Select
              label="Payment Terms"
              value={newPoData.payment_terms}
              onChange={(e) => setNewPoData({ ...newPoData, payment_terms: e.target.value })}
              options={[
                { label: 'Net 15', value: 'Net 15' },
                { label: 'Net 30', value: 'Net 30' },
                { label: 'Net 45', value: 'Net 45' },
                { label: 'Net 60', value: 'Net 60' },
              ]}
            />
          </div>

          {/* Summary Card with All Names */}
          {(() => {
            const sup = suppliers.find((s) => String(s.id) === newPoData.supplier_id);
            const inv = inventoryItems.find((i) => String(i.id) === newPoData.inventory_item_id);
            const total = Number(newPoData.quantity) * Number(newPoData.unit_price);
            return (
              <div className="p-[12px] rounded-[8px] bg-subtle border border-border-default text-[12px] space-y-[4px]">
                <div className="flex justify-between">
                  <span className="text-text-tertiary">Supplier:</span>
                  <span className="font-medium text-text-primary">{sup ? `${sup.name} (${sup.country})` : '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-tertiary">Material / SKU:</span>
                  <span className="font-medium text-text-primary">
                    {inv ? `${inv.name} (${inv.sku})` : newPoData.item_description || '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-tertiary">Requested By:</span>
                  <span className="font-medium text-text-primary">
                    {user?.full_name || 'User'} ({user ? ROLE_LABELS[user.role] : 'Staff'})
                  </span>
                </div>
                <div className="flex justify-between pt-[4px] border-t border-border-default text-[13px]">
                  <span className="font-medium text-text-secondary">Total PO Amount:</span>
                  <strong className="tabular-nums text-accent-primary">${total.toLocaleString()}</strong>
                </div>
              </div>
            );
          })()}

          <div className="flex justify-end gap-[10px] pt-[6px]">
            <Button type="button" variant="secondary" onClick={() => setIsCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Purchase Order
            </Button>
          </div>
        </form>
      </Modal>

      {/* EDIT PO MODAL */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title={selectedOrder ? `Edit ${selectedOrder.po_number}` : 'Edit Purchase Order'}
        description="Updates order supplier, SKU, quantity, or pricing in the database."
      >
        <form onSubmit={handleEditPo} className="space-y-[14px]">
          <Select
            label="Supplier"
            value={editPoData.supplier_id}
            onChange={(e) => setEditPoData({ ...editPoData, supplier_id: e.target.value })}
            options={suppliers.map((s) => ({ label: `${s.name} (${s.country})`, value: String(s.id) }))}
          />
          <Select
            label="Linked Warehouse Inventory SKU"
            value={editPoData.inventory_item_id}
            onChange={(e) => {
              const inv = inventoryItems.find((i) => String(i.id) === e.target.value);
              setEditPoData({
                ...editPoData,
                inventory_item_id: e.target.value,
                item_description: inv ? inv.name : editPoData.item_description,
                unit_price: inv ? inv.unit_cost : editPoData.unit_price,
              });
            }}
            options={[
              { label: 'No SKU Link', value: '' },
              ...inventoryItems.map((i) => ({
                label: `${i.sku} — ${i.name}`,
                value: String(i.id),
              })),
            ]}
          />
          <Input
            label="Line Item Description"
            required
            value={editPoData.item_description}
            onChange={(e) => setEditPoData({ ...editPoData, item_description: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-[12px]">
            <Input
              label="Quantity"
              type="number"
              required
              value={editPoData.quantity}
              onChange={(e) => setEditPoData({ ...editPoData, quantity: Number(e.target.value) })}
            />
            <Input
              label="Unit Price (USD)"
              type="number"
              required
              value={editPoData.unit_price}
              onChange={(e) => setEditPoData({ ...editPoData, unit_price: Number(e.target.value) })}
            />
          </div>
          <div className="grid grid-cols-2 gap-[12px]">
            <Input
              label="Payment Terms"
              value={editPoData.payment_terms}
              onChange={(e) => setEditPoData({ ...editPoData, payment_terms: e.target.value })}
            />
            <Input
              label="Expected Delivery Date"
              type="date"
              value={editPoData.expected_delivery_date}
              onChange={(e) => setEditPoData({ ...editPoData, expected_delivery_date: e.target.value })}
            />
          </div>
          <div className="p-[10px] rounded-[8px] bg-subtle text-[13px] flex justify-between">
            <span className="text-text-secondary">Updated Total Value:</span>
            <strong className="tabular-nums">
              ${(Number(editPoData.quantity) * Number(editPoData.unit_price)).toLocaleString()}
            </strong>
          </div>
          <div className="flex justify-end gap-[10px] pt-[8px]">
            <Button type="button" variant="secondary" onClick={() => setIsEditModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save PO Changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
