import React, { useEffect, useState, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { Card, CardHeader, CardBody } from '../design-system/components/Card';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { Input } from '../design-system/components/Input';
import { Select } from '../design-system/components/Select';
import { DataTable } from '../design-system/components/DataTable';
import { StatCard } from '../design-system/components/StatCard';
import { Column } from '../design-system/components/Table';
import { Package, ShoppingBag, Truck, CheckCircle2, BellRing } from 'lucide-react';
import {
  analyticsApi,
  BackendInventoryItem,
  BackendSalesOrder,
  inventoryApi,
  salesOrdersApi,
} from '../services/api';
import { useAuthStore } from '../store/authStore';
import { formatLocalDateTime } from '../utils/dateTime';
import toast from 'react-hot-toast';

const DELIVERY_LABELS: Record<string, { label: string; variant: 'neutral' | 'info' | 'warning' | 'success' }> = {
  unassigned: { label: 'Awaiting Dispatch', variant: 'neutral' },
  assigned: { label: 'Partner Assigned', variant: 'info' },
  picked_up: { label: 'Picked Up', variant: 'info' },
  in_transit: { label: 'In Transit', variant: 'warning' },
  out_for_delivery: { label: 'Out for Delivery', variant: 'warning' },
  delivered: { label: 'Delivered', variant: 'success' },
};

export const CustomerPortal: React.FC = () => {
  const { user } = useAuthStore();
  const [products, setProducts] = useState<BackendInventoryItem[]>([]);
  const [myOrders, setMyOrders] = useState<BackendSalesOrder[]>([]);
  const [alerts, setAlerts] = useState<
    { id: string; title: string; message: string; type: string; read: boolean; createdAt: string }[]
  >([]);
  const [customerName, setCustomerName] = useState(user?.full_name || 'Rohan Sharma');
  const [selectedSkuId, setSelectedSkuId] = useState('');
  const [quantity, setQuantity] = useState(10);
  const [submitting, setSubmitting] = useState(false);

  const loadPortal = useCallback(async () => {
    try {
      const custFilter = user?.full_name || customerName;
      const [invRes, soList, notifList] = await Promise.all([
        inventoryApi.list(),
        salesOrdersApi.list(),
        analyticsApi.notifications(custFilter).catch(() => []),
      ]);
      setProducts(invRes.items);
      setMyOrders(soList);
      setAlerts(notifList);
      if (invRes.items.length && !selectedSkuId) {
        setSelectedSkuId(String(invRes.items[0].id));
      }
    } catch {
      toast.error('Failed to load customer portal');
    }
  }, [selectedSkuId, user?.full_name, customerName]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  useEffect(() => {
    if (user?.full_name) {
      setCustomerName(user.full_name);
    }
  }, [user]);

  const selectedProduct = products.find((p) => String(p.id) === selectedSkuId);
  const saleUnitPrice = selectedProduct ? Math.round(selectedProduct.unit_cost * 1.15 * 100) / 100 : 0;

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setSubmitting(true);
    try {
      const created = await salesOrdersApi.create({
        customer_name: customerName.trim() || user?.full_name || 'Customer',
        customer_email: user?.email || '',
        inventory_item_id: selectedProduct.id,
        quantity: Number(quantity),
      });
      toast.success(`Order ${created.so_number} placed for ${created.customer_name}!`);
      await loadPortal();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not place order');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<BackendSalesOrder>[] = [
    {
      key: 'so_number',
      header: 'Order #',
      render: (o) => <span className="font-mono text-accent-primary font-medium">{o.so_number}</span>,
    },
    {
      key: 'customer_name',
      header: 'Customer Name',
      render: (o) => <span className="font-medium text-text-primary">{o.customer_name}</span>,
    },
    {
      key: 'item_name',
      header: 'Product / SKU',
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
      render: (o) => (
        <Badge
          variant={o.status === 'dispatched' ? 'success' : o.status === 'approved' ? 'info' : o.status === 'cancelled' ? 'neutral' : 'warning'}
          size="sm"
          dot
        >
          {o.status}
        </Badge>
      ),
    },
    {
      key: 'delivery_partner_name',
      header: 'Delivery Partner',
      render: (o) => <span className="text-[12px] text-text-secondary">{o.delivery_partner_name || 'Pending assignment'}</span>,
    },
    {
      key: 'delivery_status',
      header: 'Delivery Status & ETA',
      align: 'center',
      render: (o) => {
        const meta = DELIVERY_LABELS[o.delivery_status] || DELIVERY_LABELS.unassigned;
        return (
          <div className="flex flex-col items-center gap-[2px]">
            <Badge variant={meta.variant} size="sm" dot>{meta.label}</Badge>
            {o.expected_delivery_date && (
              <span className={`text-[11px] ${o.is_overdue ? 'text-semantic-danger font-semibold' : 'text-text-tertiary'}`}>
                {o.is_overdue ? `Delayed (Due ${o.expected_delivery_date})` : `ETA ${o.expected_delivery_date}`}
              </span>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-[20px]">
      <PageHeader
        title={`Customer Portal — ${user?.full_name || 'Customer'}`}
        description="Browse available materials, place new orders, and track your live delivery status."
        breadcrumbs={[{ label: 'Customer Portal' }]}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
        <StatCard
          label="Available Products"
          countTo={products.filter((p) => p.available_stock > 0).length}
          accentColor="#2563EB"
          icon={<Package size={18} className="text-blue-600" />}
        />
        <StatCard
          label="My Orders"
          countTo={myOrders.length}
          accentColor="#DB2777"
          icon={<ShoppingBag size={18} className="text-pink-600" />}
        />
        <StatCard
          label="Delivered Orders"
          countTo={myOrders.filter((o) => o.delivery_status === 'delivered').length}
          accentColor="#059669"
          icon={<CheckCircle2 size={18} className="text-emerald-600" />}
        />
      </div>

      {alerts.length > 0 && (
        <Card>
          <CardHeader
            title={`Delivery Alerts & ETA Updates (${alerts.length})`}
            description="Automatic notifications if your delivery date has arrived or stock refill updates your ETA."
            action={<BellRing size={18} className="text-amber-600" />}
          />
          <CardBody className="space-y-[8px]">
            {alerts.slice(0, 5).map((a) => (
              <div
                key={a.id}
                className="p-[10px] rounded-[8px] border border-amber-200 bg-amber-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-[6px]"
              >
                <div>
                  <div className="text-[13px] font-semibold text-text-primary">{a.title}</div>
                  <div className="text-[12px] text-text-secondary">{a.message}</div>
                </div>
                <span className="text-[11px] text-text-tertiary shrink-0">{formatLocalDateTime(a.createdAt)}</span>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        {/* PLACE ORDER CARD */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="Place a New Order"
            description="Your customer name is attached automatically to the order."
          />
          <CardBody>
            <form onSubmit={handlePlaceOrder} className="space-y-[14px]">
              <Input
                label="Customer Name"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
              <Select
                label="Select Product"
                value={selectedSkuId}
                onChange={(e) => setSelectedSkuId(e.target.value)}
                options={products.map((p) => ({
                  label: `${p.name} (${p.sku}) — ${p.available_stock} ${p.unit} available`,
                  value: String(p.id),
                }))}
              />
              <Input
                label="Quantity"
                type="number"
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
              />
              {selectedProduct && (
                <div className="p-[12px] rounded-[8px] bg-subtle border border-border-default text-[12px] space-y-[4px]">
                  <div className="flex justify-between">
                    <span className="text-text-tertiary">Customer:</span>
                    <strong className="text-text-primary">{customerName}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-tertiary">Unit Price:</span>
                    <span>${saleUnitPrice} / {selectedProduct.unit}</span>
                  </div>
                  <div className="flex justify-between pt-[4px] border-t border-border-default text-[13px]">
                    <span className="font-medium">Estimated Total:</span>
                    <strong className="text-accent-primary tabular-nums">
                      ${Math.round(Number(quantity) * saleUnitPrice).toLocaleString()}
                    </strong>
                  </div>
                </div>
              )}
              <Button type="submit" variant="primary" size="md" loading={submitting} className="w-full">
                Place Order
              </Button>
            </form>
          </CardBody>
        </Card>

        {/* PRODUCT CATALOG */}
        <Card className="lg:col-span-7">
          <CardHeader title="Available Product Catalog" description="Click any product to select it for ordering" />
          <div className="p-[16px] grid grid-cols-1 sm:grid-cols-2 gap-[10px] max-h-[380px] overflow-y-auto">
            {products.map((p) => (
              <div
                key={p.id}
                onClick={() => setSelectedSkuId(String(p.id))}
                className={`p-[12px] rounded-[8px] border cursor-pointer transition-colors ${
                  String(p.id) === selectedSkuId
                    ? 'border-accent-primary bg-accent-subtle/40'
                    : 'border-border-default hover:bg-subtle/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[13px] text-text-primary">{p.name}</span>
                  <Badge variant={p.available_stock > p.reorder_level ? 'success' : 'warning'} size="sm">
                    {p.available_stock} {p.unit}
                  </Badge>
                </div>
                <div className="text-[11px] font-mono text-text-tertiary mt-[2px]">{p.sku} • {p.category}</div>
                <div className="text-[12px] font-medium text-accent-primary mt-[6px]">
                  ${Math.round(p.unit_cost * 1.15).toLocaleString()} / {p.unit}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* MY ORDERS & LIVE DELIVERY TRACKING */}
      <Card>
        <CardHeader
          title="My Orders & Delivery Tracking"
          description="Live status from order approval through delivery partner dispatch"
          action={<Truck size={18} className="text-text-tertiary" />}
        />
        <div className="p-[16px]">
          <DataTable
            columns={columns}
            data={myOrders}
            keyExtractor={(o) => String(o.id)}
            searchableKey="so_number"
            searchPlaceholder="Search by Order #..."
            pageSize={10}
          />
        </div>
      </Card>
    </div>
  );
};
