import React, { useEffect, useState, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { Card, CardHeader, CardBody } from '../design-system/components/Card';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { DataTable } from '../design-system/components/DataTable';
import { Drawer } from '../design-system/components/Drawer';
import { Input } from '../design-system/components/Input';
import { Select } from '../design-system/components/Select';
import { StatCard } from '../design-system/components/StatCard';
import { Column } from '../design-system/components/Table';
import { Truck, CheckCircle2, PackageCheck, Clock, BellRing, Brain } from 'lucide-react';
import { analyticsApi, BackendSalesOrder, OverdueWatchdogReport, salesOrdersApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import toast from 'react-hot-toast';

const DELIVERY_STATUS_META: Record<
  string,
  { label: string; variant: 'neutral' | 'info' | 'warning' | 'success' }
> = {
  unassigned: { label: 'Awaiting Approval', variant: 'neutral' },
  assigned: { label: 'Partner Approved', variant: 'info' },
  picked_up: { label: 'Picked Up', variant: 'info' },
  in_transit: { label: 'In Transit', variant: 'warning' },
  out_for_delivery: { label: 'Out for Delivery', variant: 'warning' },
  delivered: { label: 'Delivered', variant: 'success' },
};

const DELIVERY_PARTNERS = [
  { label: 'Arjun Verma (Bharat Express)', value: 'Arjun Verma' },
  { label: 'Vikram Singh (FastTrack India)', value: 'Vikram Singh' },
  { label: 'Suresh Nair (Metro Logistics)', value: 'Suresh Nair' },
  { label: 'Deepak Yadav (SafeMove Cargo)', value: 'Deepak Yadav' },
];

export const Deliveries: React.FC = () => {
  const { user, can } = useAuthStore();
  const [orders, setOrders] = useState<BackendSalesOrder[]>([]);
  const [watchdog, setWatchdog] = useState<OverdueWatchdogReport | null>(null);
  const [runningWatchdog, setRunningWatchdog] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<BackendSalesOrder | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [partnerChoice, setPartnerChoice] = useState('Arjun Verma');
  const [dueDateInput, setDueDateInput] = useState('');

  const canAssignDelivery = can('deliveries:manage') || user?.role === 'warehouse_staff';
  const canUpdateStatus =
    can('deliveries:update') || can('deliveries:manage') || user?.role === 'delivery_partner';

  const loadOrders = useCallback(async () => {
    try {
      const [list, wd] = await Promise.all([
        salesOrdersApi.list(),
        analyticsApi.overdueWatchdog().catch(() => null),
      ]);
      setOrders(list.filter((o) => o.status !== 'cancelled'));
      setWatchdog(wd);
    } catch {
      toast.error('Failed to load deliveries');
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleAssignPartner = async () => {
    if (!selectedOrder) return;
    try {
      const updated = await salesOrdersApi.assignDelivery(selectedOrder.id, partnerChoice);
      toast.success(`Approved delivery for ${updated.so_number} via ${updated.delivery_partner_name}`);
      setSelectedOrder(updated);
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not assign delivery partner');
    }
  };

  const handleStatusStep = async (
    status: 'assigned' | 'picked_up' | 'in_transit' | 'out_for_delivery' | 'delivered',
  ) => {
    if (!selectedOrder) return;
    try {
      const updated = await salesOrdersApi.updateDeliveryStatus(selectedOrder.id, status);
      toast.success(`Updated ${updated.so_number} delivery to: ${DELIVERY_STATUS_META[status].label}`);
      setSelectedOrder(updated);
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not update delivery status');
    }
  };

  const handleSaveDueDate = async () => {
    if (!selectedOrder || !dueDateInput) return;
    try {
      const updated = await salesOrdersApi.updateExpectedDate(selectedOrder.id, dueDateInput);
      toast.success(`Updated expected date for ${updated.so_number} to ${dueDateInput}`);
      setSelectedOrder(updated);
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not update expected date');
    }
  };

  const handleRunOverdueWatchdog = async () => {
    setRunningWatchdog(true);
    try {
      const res = await analyticsApi.executeOverdueWatchdog();
      setWatchdog(res);
      toast.success(
        `Notified ${res.actions_taken.customers_notified.length} customer(s) & drafted ${res.actions_taken.refill_pos_created.length} stock refill PO(s)`,
      );
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Watchdog check failed');
    } finally {
      setRunningWatchdog(false);
    }
  };

  const columns: Column<BackendSalesOrder>[] = [
    {
      key: 'so_number',
      header: 'Order #',
      sortable: true,
      render: (o) => <span className="font-mono text-accent-primary font-medium">{o.so_number}</span>,
    },
    {
      key: 'customer_name',
      header: 'Customer Name',
      sortable: true,
      render: (o) => <span className="font-medium text-text-primary">{o.customer_name}</span>,
    },
    {
      key: 'item_name',
      header: 'Material / Qty',
      render: (o) => (
        <span className="text-text-secondary">
          {o.item_name} ({o.quantity} {o.unit})
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Warehouse Status',
      align: 'center',
      render: (o) => (
        <Badge variant={o.status === 'dispatched' ? 'success' : o.status === 'approved' ? 'info' : 'warning'} size="sm">
          {o.status}
        </Badge>
      ),
    },
    {
      key: 'delivery_partner_name',
      header: 'Delivery Partner',
      render: (o) => (
        <span className="font-medium text-text-primary">
          {o.delivery_partner_name || 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'delivery_status',
      header: 'Delivery Status & ML Risk',
      align: 'center',
      render: (o) => {
        const meta = DELIVERY_STATUS_META[o.delivery_status] || DELIVERY_STATUS_META.unassigned;
        const mlPred = watchdog?.ml_so_predictions.find((p) => p.id === o.id);
        return (
          <div className="flex flex-col items-center gap-[3px]">
            <Badge variant={meta.variant} size="sm" dot>{meta.label}</Badge>
            <div className="text-[11px] text-text-tertiary">
              {o.is_overdue ? (
                <span className="text-semantic-danger font-semibold">Overdue ({o.expected_delivery_date})</span>
              ) : (
                <span>Due {o.expected_delivery_date || '—'}</span>
              )}
              {mlPred && o.delivery_status !== 'delivered' && (
                <span> • ML Delay {mlPred.ml_delay_probability}%</span>
              )}
            </div>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-[20px]">
      <PageHeader
        title="Delivery Partners & Shipment Tracking"
        description="Approve customer deliveries, monitor ML delay risk, and auto-notify customers or refill stock on overdue dates."
        breadcrumbs={[{ label: 'Deliveries' }]}
        actions={
          canAssignDelivery ? (
            <Button
              variant="primary"
              size="sm"
              icon={<BellRing size={14} />}
              loading={runningWatchdog}
              onClick={handleRunOverdueWatchdog}
            >
              Notify Overdue Customers &amp; Refill Stock
            </Button>
          ) : undefined
        }
      />

      {watchdog && (watchdog.overdue_sales_orders.length > 0 || watchdog.overdue_purchase_orders.length > 0) && (
        <Card>
          <CardHeader
            title={`ML Delivery Watchdog Alert (${watchdog.overdue_sales_orders.length} Overdue Customer Orders • ${watchdog.overdue_purchase_orders.length} Overdue Inbound POs)`}
            description={`RandomForest Delay Model trained on ${watchdog.ml_training_samples} supply records detected missed delivery dates.`}
            action={<Brain size={18} className="text-accent-primary" />}
          />
          <CardBody className="grid grid-cols-1 md:grid-cols-2 gap-[10px] text-[12px]">
            {watchdog.overdue_sales_orders.slice(0, 4).map((so) => (
              <div key={so.so_number} className="p-[10px] rounded-[8px] border border-rose-200 bg-rose-50/60 flex justify-between items-center gap-[8px]">
                <div>
                  <div className="font-semibold text-text-primary">{so.so_number} • {so.customer_name}</div>
                  <div className="text-text-secondary">
                    Due {so.expected_delivery_date} ({so.days_overdue}d overdue) • {so.item_name}
                  </div>
                </div>
                <Badge variant="danger" size="sm">ML +{so.ml_expected_delay_days}d delay</Badge>
              </div>
            ))}
            {watchdog.overdue_purchase_orders.slice(0, 4).map((po) => (
              <div key={po.po_number} className="p-[10px] rounded-[8px] border border-amber-200 bg-amber-50/70 flex justify-between items-center gap-[8px]">
                <div>
                  <div className="font-semibold text-text-primary">Inbound {po.po_number} • {po.supplier_name}</div>
                  <div className="text-text-secondary">
                    Due {po.expected_delivery_date} • Backup: {po.backup_supplier_name || 'Auto'}
                  </div>
                </div>
                <Badge variant="warning" size="sm">Refill Ready</Badge>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
        <StatCard
          label="Awaiting Delivery Approval"
          countTo={orders.filter((o) => o.delivery_status === 'unassigned').length}
          accentColor="#D97706"
          icon={<Clock size={18} className="text-amber-600" />}
        />
        <StatCard
          label="Active Deliveries"
          countTo={orders.filter((o) => ['assigned', 'picked_up', 'in_transit', 'out_for_delivery'].includes(o.delivery_status)).length}
          accentColor="#2563EB"
          icon={<Truck size={18} className="text-blue-600" />}
        />
        <StatCard
          label="Delivered to Customers"
          countTo={orders.filter((o) => o.delivery_status === 'delivered').length}
          accentColor="#059669"
          icon={<CheckCircle2 size={18} className="text-emerald-600" />}
        />
      </div>

      <Card>
        <CardHeader
          title="Customer Delivery Queue"
          description="Click any order to approve a delivery partner or update shipment status"
        />
        <div className="p-[16px]">
          <DataTable
            columns={columns}
            data={orders}
            keyExtractor={(o) => String(o.id)}
            searchableKey="customer_name"
            searchPlaceholder="Search deliveries by customer name..."
            onRowClick={(o) => {
              setSelectedOrder(o);
              setPartnerChoice(o.delivery_partner_name || 'Arjun Verma');
              setDueDateInput(o.expected_delivery_date || '');
              setIsDrawerOpen(true);
            }}
            pageSize={10}
          />
        </div>
      </Card>

      <Drawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        title={selectedOrder ? `Delivery — ${selectedOrder.so_number}` : 'Delivery Details'}
        description={selectedOrder ? `Customer: ${selectedOrder.customer_name}` : ''}
        footer={<Button variant="secondary" onClick={() => setIsDrawerOpen(false)}>Close</Button>}
      >
        {selectedOrder && (
          <div className="space-y-[20px]">
            <div className="p-[14px] bg-subtle rounded-[10px] border border-border-default space-y-[6px] text-[13px]">
              <div className="flex justify-between">
                <span className="text-text-tertiary">Customer Name</span>
                <strong className="text-text-primary">{selectedOrder.customer_name}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Product</span>
                <span className="font-medium">{selectedOrder.item_name} ({selectedOrder.quantity} {selectedOrder.unit})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Delivery Partner</span>
                <span className="font-medium">{selectedOrder.delivery_partner_name || 'Not assigned'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Expected Delivery Date</span>
                <span className={`font-medium ${selectedOrder.is_overdue ? 'text-semantic-danger' : ''}`}>
                  {selectedOrder.expected_delivery_date || '—'} {selectedOrder.is_overdue ? '(Overdue)' : ''}
                </span>
              </div>
              <div className="flex justify-between items-center pt-[4px] border-t border-border-default">
                <span className="text-text-tertiary">Current Delivery Status</span>
                <Badge
                  variant={(DELIVERY_STATUS_META[selectedOrder.delivery_status] || DELIVERY_STATUS_META.unassigned).variant}
                  size="sm"
                  dot
                >
                  {(DELIVERY_STATUS_META[selectedOrder.delivery_status] || DELIVERY_STATUS_META.unassigned).label}
                </Badge>
              </div>
            </div>

            {canAssignDelivery && (
              <div className="p-[14px] bg-white border border-border-default rounded-[10px] space-y-[10px]">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-text-primary">
                  Update Expected Delivery Date
                </div>
                <div className="flex items-end gap-[8px]">
                  <div className="flex-1">
                    <Input
                      label="Due Date"
                      type="date"
                      value={dueDateInput}
                      onChange={(e) => setDueDateInput(e.target.value)}
                    />
                  </div>
                  <Button variant="secondary" size="sm" onClick={handleSaveDueDate}>
                    Save Date
                  </Button>
                </div>
              </div>
            )}

            {canAssignDelivery && selectedOrder.status !== 'pending' && (
              <div className="p-[14px] bg-white border border-border-default rounded-[10px] space-y-[10px]">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-text-primary">
                  Approve &amp; Assign Delivery Partner
                </div>
                <Select
                  label="Select Delivery Partner"
                  value={partnerChoice}
                  onChange={(e) => setPartnerChoice(e.target.value)}
                  options={DELIVERY_PARTNERS}
                />
                <Button variant="primary" size="sm" icon={<CheckCircle2 size={14} />} onClick={handleAssignPartner}>
                  Approve Delivery Partner
                </Button>
              </div>
            )}

            {canUpdateStatus && selectedOrder.status !== 'pending' && (
              <div className="p-[14px] bg-white border border-border-default rounded-[10px] space-y-[10px]">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-text-primary">
                  Update Live Delivery Status
                </div>
                <div className="flex flex-wrap gap-[8px]">
                  <Button variant="secondary" size="sm" onClick={() => handleStatusStep('picked_up')}>
                    Picked Up
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleStatusStep('in_transit')}>
                    In Transit
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleStatusStep('out_for_delivery')}>
                    Out for Delivery
                  </Button>
                  <Button variant="primary" size="sm" icon={<PackageCheck size={14} />} onClick={() => handleStatusStep('delivered')}>
                    Mark Delivered
                  </Button>
                </div>
              </div>
            )}

            {selectedOrder.status === 'pending' && (
              <div className="p-[12px] rounded-[8px] bg-amber-50 border border-amber-200 text-[12px] text-amber-900">
                This customer order is still <strong>Pending Approval</strong>. A Manager or Admin must approve it in <strong>Sales &amp; Customers</strong> before delivery can be assigned.
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
