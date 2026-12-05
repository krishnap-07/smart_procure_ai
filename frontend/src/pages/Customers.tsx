import React, { useEffect, useState, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { Card, CardHeader } from '../design-system/components/Card';
import { DataTable } from '../design-system/components/DataTable';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { Avatar } from '../design-system/components/Avatar';
import { Drawer } from '../design-system/components/Drawer';
import { Modal } from '../design-system/components/Modal';
import { Input } from '../design-system/components/Input';
import { Select } from '../design-system/components/Select';
import { Tabs, TabItem } from '../design-system/components/Tabs';
import { StatCard } from '../design-system/components/StatCard';
import { mockCustomers, Customer } from '../data/mockData';
import { Column } from '../design-system/components/Table';
import { Plus, CheckCircle2, Truck, XCircle, Trash2, ShoppingBag, Users, Download } from 'lucide-react';
import {
  BackendInventoryItem,
  BackendSalesOrder,
  inventoryApi,
  salesOrdersApi,
} from '../services/api';
import { useAuthStore } from '../store/authStore';
import { downloadCSV } from '../utils/exportData';
import toast from 'react-hot-toast';

const SO_STATUS_META: Record<string, { label: string; variant: 'warning' | 'info' | 'success' | 'neutral' }> = {
  pending: { label: 'Pending', variant: 'warning' },
  approved: { label: 'Approved', variant: 'info' },
  dispatched: { label: 'Dispatched', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

export const Customers: React.FC = () => {
  const { user, can } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'orders' | 'accounts'>('orders');
  const [salesOrders, setSalesOrders] = useState<BackendSalesOrder[]>([]);
  const [inventoryItems, setInventoryItems] = useState<BackendInventoryItem[]>([]);
  const [selectedSO, setSelectedSO] = useState<BackendSalesOrder | null>(null);
  const [isSoDrawerOpen, setIsSoDrawerOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const [customers] = useState<Customer[]>(mockCustomers);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [isCustDrawerOpen, setIsCustDrawerOpen] = useState(false);

  const [newOrder, setNewOrder] = useState({
    customer_name: 'Rohan Sharma',
    customer_email: 'rohan@customer.in',
    inventory_item_id: '',
    quantity: 10,
  });

  const canPlace = can('orders:create');
  const canApprove = can('orders:approve');
  const canDispatch = can('orders:receive');
  const canDelete = user?.role === 'admin' || user?.role === 'procurement_manager';

  const loadData = useCallback(async () => {
    try {
      const [soList, invRes] = await Promise.all([salesOrdersApi.list(), inventoryApi.list()]);
      setSalesOrders(soList);
      setInventoryItems(invRes.items);
      setNewOrder((prev) => ({
        ...prev,
        inventory_item_id: prev.inventory_item_id || (invRes.items[0] ? String(invRes.items[0].id) : ''),
      }));
    } catch {
      toast.error('Failed to load customer sales orders');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await salesOrdersApi.create({
        customer_name: newOrder.customer_name,
        customer_email: newOrder.customer_email,
        inventory_item_id: Number(newOrder.inventory_item_id),
        quantity: Number(newOrder.quantity),
      });
      toast.success(`Placed ${created.so_number} (Pending Approval)`);
      setIsCreateOpen(false);
      await loadData();
      setSelectedSO(created);
      setIsSoDrawerOpen(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not place sales order');
    }
  };

  const handleSoAction = async (
    action: 'approve' | 'dispatch' | 'cancel' | 'delete',
    so: BackendSalesOrder,
  ) => {
    try {
      if (action === 'delete') {
        await salesOrdersApi.remove(so.id);
        toast.success(`Deleted ${so.so_number}`);
        setIsSoDrawerOpen(false);
        setSelectedSO(null);
      } else {
        const updated =
          action === 'approve'
            ? await salesOrdersApi.approve(so.id)
            : action === 'dispatch'
              ? await salesOrdersApi.dispatch(so.id)
              : await salesOrdersApi.cancel(so.id);
        const msg =
          action === 'approve'
            ? `Approved ${updated.so_number}`
            : action === 'dispatch'
              ? `Dispatched ${updated.so_number} — stock deducted!`
              : `Cancelled ${updated.so_number}`;
        toast.success(msg);
        setSelectedSO(updated);
      }
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || `Action '${action}' denied`);
    }
  };

  const soColumns: Column<BackendSalesOrder>[] = [
    {
      key: 'so_number',
      header: 'Sales Order',
      sortable: true,
      render: (o) => <span className="font-mono text-accent-primary font-medium">{o.so_number}</span>,
    },
    {
      key: 'customer_name',
      header: 'Customer',
      sortable: true,
      render: (o) => <span className="font-medium text-text-primary">{o.customer_name}</span>,
    },
    {
      key: 'item_name',
      header: 'Product / SKU',
      sortable: true,
      render: (o) => (
        <div>
          <span className="text-text-primary block">{o.item_name}</span>
          <span className="text-[11px] font-mono text-text-tertiary">{o.sku}</span>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Qty',
      align: 'right',
      render: (o) => <span className="tabular-nums">{o.quantity} {o.unit}</span>,
    },
    {
      key: 'total_amount',
      header: 'Total',
      align: 'right',
      render: (o) => <span className="tabular-nums font-semibold">${o.total_amount.toLocaleString()}</span>,
    },
    {
      key: 'status',
      header: 'Order Status',
      align: 'center',
      render: (o) => {
        const meta = SO_STATUS_META[o.status] || { label: o.status, variant: 'neutral' as const };
        return <Badge variant={meta.variant} size="sm" dot>{meta.label}</Badge>;
      },
    },
    {
      key: 'delivery_partner_name',
      header: 'Delivery Partner',
      render: (o) => <span className="text-[12px] text-text-secondary">{o.delivery_partner_name || 'Unassigned'}</span>,
    },
    {
      key: 'delivery_status',
      header: 'Delivery Status',
      align: 'center',
      render: (o) => (
        <Badge variant={o.delivery_status === 'delivered' ? 'success' : o.delivery_status === 'unassigned' ? 'neutral' : 'info'} size="sm">
          {(o.delivery_status || 'unassigned').replace(/_/g, ' ')}
        </Badge>
      ),
    },
  ];

  const customerColumns: Column<Customer>[] = [
    {
      key: 'name',
      header: 'Customer Organization',
      sortable: true,
      render: (c) => (
        <div className="flex items-center gap-[10px]">
          <Avatar name={c.name} size="sm" />
          <div>
            <span className="font-medium text-text-primary block">{c.name}</span>
            <span className="text-[12px] text-text-tertiary">{c.city}, {c.country}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'industry',
      header: 'Industry',
      sortable: true,
      render: (c) => <span className="text-text-secondary">{c.industry}</span>,
    },
    {
      key: 'tier',
      header: 'Tier',
      align: 'center',
      render: (c) => <Badge variant={c.tier === 'Strategic' ? 'info' : 'neutral'} size="sm">{c.tier}</Badge>,
    },
    {
      key: 'totalSpend',
      header: 'Total Revenue',
      align: 'right',
      render: (c) => <span className="tabular-nums font-semibold">${(c.totalSpend / 1000000).toFixed(2)}M</span>,
    },
  ];

  const tabs: TabItem[] = [
    { id: 'orders', label: 'Customer Sales Orders', count: salesOrders.length },
    { id: 'accounts', label: 'Customer Accounts', count: customers.length },
  ];

  const selectedInv = inventoryItems.find((i) => String(i.id) === newOrder.inventory_item_id);
  const estSaleUnit = selectedInv ? Math.round(selectedInv.unit_cost * 1.15 * 100) / 100 : 0;

  return (
    <div className="space-y-[20px]">
      <PageHeader
        title="Sales Orders & Customers"
        description="Place customer sales orders, approve shipments, and dispatch goods from warehouse stock."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Sales & Customers' }]}
        actions={
          <div className="flex items-center gap-[8px]">
            <Button
              variant="secondary"
              size="sm"
              icon={<Download size={14} />}
              onClick={() => {
                downloadCSV('smartprocure_sales_orders.csv', salesOrders);
                toast.success('Sales Orders CSV downloaded');
              }}
            >
              Export CSV
            </Button>
            {canPlace && (
              <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setIsCreateOpen(true)}>
                Place Sales Order
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[16px]">
        <StatCard
          label="Total Sales Orders"
          countTo={salesOrders.length}
          accentColor="#DB2777"
          icon={<ShoppingBag size={18} className="text-pink-600" />}
        />
        <StatCard
          label="Pending Orders"
          countTo={salesOrders.filter((o) => o.status === 'pending').length}
          accentColor="#D97706"
          icon={<Truck size={18} className="text-amber-600" />}
        />
        <StatCard
          label="Approved Orders"
          countTo={salesOrders.filter((o) => o.status === 'approved').length}
          accentColor="#0284C7"
          icon={<CheckCircle2 size={18} className="text-sky-600" />}
        />
        <StatCard
          label="Customer Accounts"
          countTo={customers.length}
          accentColor="#2563EB"
          icon={<Users size={18} className="text-blue-600" />}
        />
      </div>

      <Tabs tabs={tabs} activeTab={activeTab} onChange={(id) => setActiveTab(id as 'orders' | 'accounts')} />

      {activeTab === 'orders' ? (
        <div className="space-y-[20px]">
          <Card>
            <CardHeader
              title={`Pending Sales Orders (${salesOrders.filter((o) => o.status === 'pending').length})`}
              description="New customer orders awaiting manager review & approval"
            />
            <div className="p-[16px]">
              <DataTable
                columns={soColumns}
                data={salesOrders.filter((o) => o.status === 'pending')}
                keyExtractor={(o) => String(o.id)}
                searchableKey="customer_name"
                searchPlaceholder="Search pending orders by customer..."
                onRowClick={(o) => {
                  setSelectedSO(o);
                  setIsSoDrawerOpen(true);
                }}
                pageSize={8}
              />
            </div>
          </Card>

          <Card>
            <CardHeader
              title={`Approved & Dispatched Orders (${salesOrders.filter((o) => o.status !== 'pending').length})`}
              description="Orders approved for warehouse dispatch, transit, or completed delivery"
            />
            <div className="p-[16px]">
              <DataTable
                columns={soColumns}
                data={salesOrders.filter((o) => o.status !== 'pending')}
                keyExtractor={(o) => String(o.id)}
                searchableKey="customer_name"
                searchPlaceholder="Search approved orders by customer..."
                onRowClick={(o) => {
                  setSelectedSO(o);
                  setIsSoDrawerOpen(true);
                }}
                pageSize={8}
              />
            </div>
          </Card>
        </div>
      ) : (
        <DataTable
          columns={customerColumns}
          data={customers}
          keyExtractor={(c) => c.id}
          searchableKey="name"
          searchPlaceholder="Search customer accounts..."
          onRowClick={(c) => {
            setSelectedCustomer(c);
            setIsCustDrawerOpen(true);
          }}
          pageSize={10}
        />
      )}

      {/* SALES ORDER DETAIL DRAWER */}
      <Drawer
        isOpen={isSoDrawerOpen}
        onClose={() => setIsSoDrawerOpen(false)}
        title={selectedSO ? `Sales Order ${selectedSO.so_number}` : 'Sales Order'}
        description={selectedSO ? `${selectedSO.customer_name} • Ordered ${selectedSO.order_date || ''}` : ''}
        footer={<Button variant="secondary" onClick={() => setIsSoDrawerOpen(false)}>Close</Button>}
      >
        {selectedSO && (
          <div className="space-y-[20px]">
            <div className="p-[16px] bg-subtle border border-border-default rounded-[10px] flex items-center justify-between">
              <div>
                <span className="text-[12px] text-text-tertiary">Order Status</span>
                <div className="mt-[4px]">
                  <Badge variant={SO_STATUS_META[selectedSO.status]?.variant || 'neutral'} size="md" dot>
                    {SO_STATUS_META[selectedSO.status]?.label || selectedSO.status}
                  </Badge>
                </div>
              </div>
              <div className="text-right">
                <span className="text-[12px] text-text-tertiary">Order Value</span>
                <div className="text-[18px] font-semibold tabular-nums">${selectedSO.total_amount.toLocaleString()}</div>
              </div>
            </div>

            <div className="p-[14px] bg-white border border-border-default rounded-[10px] space-y-[10px]">
              <span className="text-[12px] font-semibold uppercase tracking-wider block">Order Actions</span>
              <div className="flex flex-wrap gap-[8px]">
                {selectedSO.status === 'pending' && canApprove && (
                  <Button variant="primary" size="sm" icon={<CheckCircle2 size={14} />} onClick={() => handleSoAction('approve', selectedSO)}>
                    Approve Order
                  </Button>
                )}
                {selectedSO.status === 'approved' && canDispatch && (
                  <Button variant="primary" size="sm" icon={<Truck size={14} />} onClick={() => handleSoAction('dispatch', selectedSO)}>
                    Dispatch &amp; Deduct Stock
                  </Button>
                )}
                {!['dispatched', 'cancelled'].includes(selectedSO.status) && canApprove && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="text-semantic-danger border-rose-200 hover:bg-semantic-danger-bg"
                    icon={<XCircle size={14} />}
                    onClick={() => handleSoAction('cancel', selectedSO)}
                  >
                    Cancel Order
                  </Button>
                )}
                {canDelete && (
                  <Button variant="danger" size="sm" icon={<Trash2 size={14} />} onClick={() => handleSoAction('delete', selectedSO)}>
                    Delete Order
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-[8px] text-[13px] p-[14px] bg-subtle rounded-[8px] border border-border-default">
              <div className="flex justify-between"><span className="text-text-tertiary">Item</span><span className="font-medium">{selectedSO.item_name} ({selectedSO.sku})</span></div>
              <div className="flex justify-between"><span className="text-text-tertiary">Quantity</span><span className="font-medium">{selectedSO.quantity} {selectedSO.unit}</span></div>
              <div className="flex justify-between"><span className="text-text-tertiary">Placed By</span><span className="font-medium">{selectedSO.created_by}</span></div>
              <div className="flex justify-between"><span className="text-text-tertiary">Approved By</span><span className="font-medium">{selectedSO.approved_by || 'Pending'}</span></div>
              <div className="flex justify-between"><span className="text-text-tertiary">Dispatched By</span><span className="font-medium">{selectedSO.dispatched_by || 'Not shipped'}</span></div>
            </div>
          </div>
        )}
      </Drawer>

      {/* PLACE SALES ORDER MODAL */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Place Customer Sales Order"
        description="Creates a pending customer order. Dispatching it automatically deducts stock from inventory."
      >
        <form onSubmit={handlePlaceOrder} className="space-y-[14px]">
          <Input
            label="Customer Name"
            required
            value={newOrder.customer_name}
            onChange={(e) => setNewOrder({ ...newOrder, customer_name: e.target.value })}
            placeholder="e.g. Apex Motors Ltd"
          />
          <Select
            label="Select Material / SKU"
            value={newOrder.inventory_item_id}
            onChange={(e) => setNewOrder({ ...newOrder, inventory_item_id: e.target.value })}
            options={inventoryItems.map((i) => ({
              label: `${i.name} (${i.sku}) — Available: ${i.available_stock} ${i.unit}`,
              value: String(i.id),
            }))}
          />
          <Input
            label="Quantity"
            type="number"
            required
            value={newOrder.quantity}
            onChange={(e) => setNewOrder({ ...newOrder, quantity: Number(e.target.value) })}
          />
          {selectedInv && (
            <div className="p-[10px] rounded-[8px] bg-subtle text-[13px] flex justify-between">
              <span className="text-text-secondary">Order Total (${estSaleUnit}/{selectedInv.unit}):</span>
              <strong className="tabular-nums">${Math.round(Number(newOrder.quantity) * estSaleUnit).toLocaleString()}</strong>
            </div>
          )}
          <div className="flex justify-end gap-[10px] pt-[8px]">
            <Button type="button" variant="secondary" onClick={() => setIsCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Place Order</Button>
          </div>
        </form>
      </Modal>

      {/* CUSTOMER ACCOUNT DRAWER */}
      <Drawer
        isOpen={isCustDrawerOpen}
        onClose={() => setIsCustDrawerOpen(false)}
        title={selectedCustomer?.name || 'Customer'}
        description={selectedCustomer ? `${selectedCustomer.industry} • ${selectedCustomer.city}` : ''}
      >
        {selectedCustomer && (
          <div className="space-y-[10px] text-[13px]">
            <div className="flex justify-between py-[6px] border-b border-border-default">
              <span className="text-text-tertiary">Tier</span><span className="font-medium">{selectedCustomer.tier}</span>
            </div>
            <div className="flex justify-between py-[6px] border-b border-border-default">
              <span className="text-text-tertiary">Account Manager</span><span className="font-medium">{selectedCustomer.accountManager}</span>
            </div>
            <div className="flex justify-between py-[6px] border-b border-border-default">
              <span className="text-text-tertiary">Satisfaction / Retention</span><span className="font-medium">{selectedCustomer.satisfaction}% / {selectedCustomer.retention}%</span>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
