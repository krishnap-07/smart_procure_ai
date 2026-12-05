import React, { useEffect, useState, useCallback } from 'react';
import { StatCard } from '../design-system/components/StatCard';
import { Card, CardHeader, CardBody } from '../design-system/components/Card';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { Table, Column } from '../design-system/components/Table';
import { StaggerContainer, StaggerItem } from '../design-system/motion/StaggerContainer';
import { RefreshCw, ArrowUpRight, Clock, Users, ShoppingCart, DollarSign, Sparkles, Package } from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { useNavigate } from 'react-router-dom';
import {
  analyticsApi,
  BackendInventoryItem,
  BackendPurchaseOrder,
  BackendSupplier,
  inventoryApi,
  ordersApi,
  suppliersApi,
} from '../services/api';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';
import { ROLE_BADGE_VARIANTS, ROLE_LABELS } from '../utils/permissions';
import { formatLocalDateTime } from '../utils/dateTime';

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user, can } = useAuthStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [metrics, setMetrics] = useState({
    total_spend: 0,
    active_suppliers: 0,
    total_orders: 0,
    high_risk_alerts: 0,
    on_time_delivery: 94.2,
    inventory_value: 0,
    total_skus: 0,
    low_stock_alerts: 0,
    po_status_breakdown: {} as Record<string, number>,
  });
  const [suppliers, setSuppliers] = useState<BackendSupplier[]>([]);
  const [orders, setOrders] = useState<BackendPurchaseOrder[]>([]);
  const [inventoryItems, setInventoryItems] = useState<BackendInventoryItem[]>([]);
  const [requestingFillupId, setRequestingFillupId] = useState<number | null>(null);
  const [notifications, setNotifications] = useState<
    { id: string; title: string; message: string; type: string; targetUrl?: string; createdAt: string }[]
  >([]);

  const isWarehouseStaff = user?.role === 'warehouse_staff';

  const loadDashboard = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [dash, supList, poList, notifList, invRes] = await Promise.all([
        analyticsApi.dashboard(),
        suppliersApi.list(),
        ordersApi.list(),
        analyticsApi.notifications(),
        inventoryApi.list(),
      ]);
      setMetrics(dash);
      setSuppliers(supList);
      setOrders(poList);
      setNotifications(notifList);
      setInventoryItems(invRes.items);
    } catch {
      // ignore transient errors
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const handleRequestFillupToManager = async (item: BackendInventoryItem) => {
    const supplierId = item.supplier_id || suppliers[0]?.id;
    if (!supplierId) {
      toast.error('No supplier available for fillup request');
      return;
    }
    const orderQty = Math.max(25, Math.round(item.max_capacity - item.current_stock));
    setRequestingFillupId(item.id);
    try {
      const po = await ordersApi.create({
        supplier_id: supplierId,
        inventory_item_id: item.id,
        commodity: item.category,
        item_description: `[Warehouse Fillup Request] ${item.name}`,
        quantity: orderQty,
        unit: item.unit,
        unit_price: item.unit_cost,
      });
      await analyticsApi.createNotification({
        title: `Fillup Request from Warehouse: ${item.sku}`,
        message: `${user?.full_name || 'Warehouse Staff'} requested ${orderQty} ${item.unit} of ${item.name} (${po.po_number}) for Manager approval.`,
        severity: item.current_stock <= item.reorder_level ? 'critical' : 'warning',
      });
      toast.success(`Fillup request ${po.po_number} sent to Manager for approval!`);
      await loadDashboard();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not submit fillup request');
    } finally {
      setRequestingFillupId(null);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const spendTrendData = [
    { month: 'Jan', spend: 1.45, baseline: 1.60 },
    { month: 'Feb', spend: 1.62, baseline: 1.65 },
    { month: 'Mar', spend: 1.78, baseline: 1.72 },
    { month: 'Apr', spend: 1.54, baseline: 1.75 },
    { month: 'May', spend: 1.89, baseline: 1.82 },
    { month: 'Jun', spend: 2.05, baseline: 1.90 },
    { month: 'Jul', spend: 1.92, baseline: 1.95 },
    { month: 'Aug', spend: 2.15, baseline: 2.02 },
    { month: 'Sep', spend: 2.28, baseline: 2.10 },
    { month: 'Oct', spend: 2.12, baseline: 2.18 },
    { month: 'Nov', spend: 2.34, baseline: 2.25 },
    { month: 'Dec', spend: Number((metrics.total_spend / 1000000).toFixed(2)) || 1.35, baseline: 2.30 },
  ];

  const statusColorMap: Record<string, { label: string; color: string }> = {
    delivered: { label: 'Delivered', color: '#15803D' },
    'in-transit': { label: 'In Transit', color: '#2563EB' },
    approved: { label: 'Approved', color: '#0891B2' },
    pending: { label: 'Pending', color: '#D97706' },
    delayed: { label: 'Delayed', color: '#B91C1C' },
    cancelled: { label: 'Cancelled', color: '#71717A' },
  };

  const orderStatusData = Object.entries(metrics.po_status_breakdown).map(([key, val]) => ({
    name: statusColorMap[key]?.label || key,
    value: val,
    color: statusColorMap[key]?.color || '#64748B',
  }));

  const topSuppliers = [...suppliers]
    .sort((a, b) => b.overall_score - a.overall_score)
    .slice(0, 5);

  const upcomingOrders = orders
    .filter((o) => ['pending', 'approved', 'in-transit', 'delayed'].includes(o.status))
    .slice(0, 6);

  const upcomingColumns: Column<BackendPurchaseOrder>[] = [
    {
      key: 'po_number',
      header: 'PO Number',
      render: (o) => <span className="font-mono text-accent-primary font-medium">{o.po_number}</span>,
    },
    {
      key: 'supplier_name',
      header: 'Supplier',
      render: (o) => (
        <span
          className="font-medium hover:underline cursor-pointer"
          onClick={() => navigate(`/suppliers/${o.supplier_id}`)}
        >
          {o.supplier_name}
        </span>
      ),
    },
    {
      key: 'item_description',
      header: 'Material / SKU',
      render: (o) => <span className="text-text-secondary truncate max-w-[220px] block">{o.item_description}</span>,
    },
    {
      key: 'expected_delivery_date',
      header: 'ETA',
      render: (o) => <span className="tabular-nums text-text-secondary">{o.expected_delivery_date || '—'}</span>,
    },
    {
      key: 'total_amount',
      header: 'Amount',
      align: 'right',
      render: (o) => <span className="tabular-nums font-medium">${o.total_amount.toLocaleString()}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (o) => {
        const variants: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
          delivered: 'success',
          approved: 'info',
          'in-transit': 'info',
          pending: 'warning',
          delayed: 'danger',
          cancelled: 'neutral',
        };
        return <Badge variant={variants[o.status] || 'neutral'} size="sm" dot>{o.status}</Badge>;
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (o) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(`/orders?po=${o.po_number}`)}
          className="text-[12px] h-[28px] px-[8px]"
        >
          Manage
        </Button>
      ),
    },
  ];

  const roleDashboardCopy: Record<string, { title: string; subtitle: string }> = {
    admin: {
      title: 'Enterprise Operations Command Center',
      subtitle: 'Full visibility across warehouse stock, purchase order approvals, suppliers, and audit logs.',
    },
    procurement_manager: {
      title: 'Procurement & Vendor Command Center',
      subtitle: 'Approve pending purchase orders, monitor supplier SLAs, and manage sourcing spend.',
    },
    warehouse_staff: {
      title: 'Warehouse Stock Monitoring & Fillup Requests',
      subtitle: 'Monitor warehouse stock levels and send material fillup requests to the Procurement Manager for approval.',
    },
    viewer: {
      title: 'Executive Operations Overview',
      subtitle: 'Read-only visibility into current stock levels, active orders, and vendor status.',
    },
  };
  const activeCopy = (user && roleDashboardCopy[user.role]) || roleDashboardCopy.admin;

  if (isWarehouseStaff) {
    const lowStockItems = inventoryItems.filter((i) => i.current_stock <= i.reorder_level);
    return (
      <StaggerContainer className="space-y-[24px]">
        <StaggerItem>
          <div className="rounded-[12px] p-[20px] bg-hero-gradient border border-border-default shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-[16px]">
            <div>
              <div className="flex items-center gap-[8px]">
                <span className="px-[8px] py-[2px] rounded-full bg-white text-accent-primary text-[11px] font-semibold border border-indigo-100 shadow-xs flex items-center gap-[4px]">
                  <Sparkles size={12} /> Warehouse Workspace
                </span>
                {user && (
                  <Badge variant={ROLE_BADGE_VARIANTS[user.role]} size="sm" dot>
                    {ROLE_LABELS[user.role]}
                  </Badge>
                )}
              </div>
              <h1 className="text-[24px] font-semibold text-text-primary tracking-tight mt-[6px]">
                {activeCopy.title}
              </h1>
              <p className="text-[13px] text-text-secondary mt-[2px]">
                {activeCopy.subtitle}
              </p>
            </div>
            <div className="flex items-center gap-[8px] shrink-0">
              <Button
                variant="secondary"
                size="sm"
                icon={<RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />}
                onClick={loadDashboard}
              >
                Refresh
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<Package size={14} />}
                onClick={() => navigate('/inventory')}
              >
                Open 3D Warehouse
              </Button>
            </div>
          </div>
        </StaggerItem>

        <StaggerItem>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
            <StatCard
              label="Total Warehouse SKUs"
              countTo={inventoryItems.length}
              accentColor="#D97706"
              icon={<Package size={18} className="text-amber-600" />}
            />
            <StatCard
              label="Low / Critical Stock Items"
              countTo={lowStockItems.length}
              accentColor="#B91C1C"
              icon={<Clock size={18} className="text-semantic-danger" />}
            />
            <StatCard
              label="Pending Manager Approval"
              countTo={orders.filter((o) => o.status === 'pending').length}
              accentColor="#2563EB"
              icon={<ShoppingCart size={18} className="text-feature-orders" />}
            />
          </div>
        </StaggerItem>

        <StaggerItem>
          <Card>
            <CardHeader
              title="Warehouse Stock Monitor & Manager Fillup Requests"
              description="Request a fillup for low stock materials — requests go to the Procurement Manager for approval before the order is placed."
            />
            <div className="p-[16px] overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-subtle border-b border-border-default text-text-secondary text-[12px]">
                  <tr>
                    <th className="p-[10px]">SKU / Material</th>
                    <th className="p-[10px]">Bay Location</th>
                    <th className="p-[10px] text-right">Current Stock</th>
                    <th className="p-[10px] text-right">Reorder Level</th>
                    <th className="p-[10px] text-center">Status</th>
                    <th className="p-[10px] text-right">Fillup Request</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {inventoryItems.map((item) => {
                    const isLow = item.current_stock <= item.reorder_level;
                    const pendingReq = orders.find(
                      (o) => o.inventory_item_id === item.id && o.status === 'pending',
                    );
                    return (
                      <tr key={item.id} className="hover:bg-subtle/40">
                        <td className="p-[10px]">
                          <div className="font-mono text-[12px] text-accent-primary font-medium">{item.sku}</div>
                          <div className="font-medium text-text-primary">{item.name}</div>
                        </td>
                        <td className="p-[10px] text-text-secondary font-mono text-[12px]">
                          {item.warehouse_location}
                        </td>
                        <td className="p-[10px] text-right tabular-nums font-semibold">
                          {item.current_stock} / {item.max_capacity} {item.unit}
                        </td>
                        <td className="p-[10px] text-right tabular-nums text-text-secondary">
                          {item.reorder_level} {item.unit}
                        </td>
                        <td className="p-[10px] text-center">
                          <Badge
                            variant={item.status === 'Critical' ? 'danger' : item.status === 'Low Stock' ? 'warning' : 'success'}
                            size="sm"
                            dot
                          >
                            {item.status}
                          </Badge>
                        </td>
                        <td className="p-[10px] text-right">
                          {pendingReq ? (
                            <Badge variant="info" size="sm">
                              Sent ({pendingReq.po_number})
                            </Badge>
                          ) : (
                            <Button
                              variant={isLow ? 'primary' : 'secondary'}
                              size="sm"
                              loading={requestingFillupId === item.id}
                              onClick={() => handleRequestFillupToManager(item)}
                            >
                              Request Fillup (To Manager)
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </StaggerItem>
      </StaggerContainer>
    );
  }

  return (
    <StaggerContainer className="space-y-[24px]">
      <StaggerItem>
        <div className="rounded-[12px] p-[20px] bg-hero-gradient border border-border-default shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-[16px]">
          <div>
            <div className="flex items-center gap-[8px]">
              <span className="px-[8px] py-[2px] rounded-full bg-white text-accent-primary text-[11px] font-semibold border border-indigo-100 shadow-xs flex items-center gap-[4px]">
                <Sparkles size={12} /> Role Workspace
              </span>
              {user && (
                <Badge variant={ROLE_BADGE_VARIANTS[user.role]} size="sm" dot>
                  {ROLE_LABELS[user.role]}
                </Badge>
              )}
            </div>
            <h1 className="text-[24px] font-semibold text-text-primary tracking-tight mt-[6px]">
              {activeCopy.title}
            </h1>
            <p className="text-[13px] text-text-secondary mt-[2px]">
              {activeCopy.subtitle}
            </p>
          </div>
          <div className="flex items-center gap-[8px] shrink-0">
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />}
              onClick={loadDashboard}
            >
              Refresh
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Package size={14} />}
              onClick={() => navigate('/inventory')}
            >
              Warehouse 3D
            </Button>
            {can('orders:create') && (
              <Button
                variant="primary"
                size="sm"
                icon={<ArrowUpRight size={14} />}
                onClick={() => navigate('/orders?action=new')}
              >
                Create PO
              </Button>
            )}
          </div>
        </div>
      </StaggerItem>

      {/* ROW 1: 4 LIVE STAT CARDS */}
      <StaggerItem>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[16px]">
          <StatCard
            label="Warehouse Holding Value"
            countTo={Number((metrics.inventory_value / 1000000).toFixed(2))}
            decimals={2}
            formatter={(v) => `$${v}M`}
            accentColor="#D97706"
            trend={{ value: `${metrics.low_stock_alerts} alerts`, direction: metrics.low_stock_alerts > 0 ? 'up' : 'down', label: `${metrics.total_skus} active SKUs` }}
            sparklineData={[2.1, 2.2, 2.35, 2.4, Number((metrics.inventory_value / 1000000).toFixed(2)) || 2.4]}
            icon={<Package size={18} className="text-amber-600" />}
          />
          <StatCard
            label="Active Suppliers"
            countTo={metrics.active_suppliers}
            accentColor="#4F46E5"
            trend={{ value: `${metrics.high_risk_alerts} high risk`, direction: 'neutral', label: 'monitored vendors' }}
            sparklineData={[8, 9, 9, 10, metrics.active_suppliers || 10]}
            icon={<Users size={18} className="text-accent-primary" />}
          />
          <StatCard
            label="Tracked Purchase Orders"
            countTo={metrics.total_orders}
            accentColor="#2563EB"
            trend={{ value: `${metrics.on_time_delivery}%`, direction: 'up', label: 'on-time rate' }}
            sparklineData={[4, 5, 6, 7, metrics.total_orders || 7]}
            icon={<ShoppingCart size={18} className="text-feature-orders" />}
          />
          <StatCard
            label="Total Active PO Spend"
            countTo={Number((metrics.total_spend / 1000000).toFixed(2))}
            decimals={2}
            formatter={(v) => `$${v}M`}
            accentColor="#059669"
            trend={{ value: 'Live DB', direction: 'up', label: 'non-cancelled orders' }}
            sparklineData={[0.9, 1.0, 1.15, 1.2, Number((metrics.total_spend / 1000000).toFixed(2)) || 1.2]}
            icon={<DollarSign size={18} className="text-semantic-success" />}
          />
        </div>
      </StaggerItem>

      {/* ROW 2: SPEND TREND & ORDER DISTRIBUTION */}
      <StaggerItem>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
          <Card className="lg:col-span-8">
            <CardHeader
              title="Spend Trend (Last 12 Months)"
              description="Historical procurement expenditures vs projected cost baseline ($M USD)"
              action={
                <div className="flex items-center gap-[12px] text-[12px] text-text-secondary select-none">
                  <span className="flex items-center gap-[6px]">
                    <span className="w-[10px] h-[10px] bg-accent-primary rounded-full" /> Actual Spend
                  </span>
                  <span className="flex items-center gap-[6px]">
                    <span className="w-[10px] h-[2px] bg-text-tertiary" /> Baseline
                  </span>
                </div>
              }
            />
            <CardBody className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={spendTrendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="spendGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E5E4" />
                  <XAxis dataKey="month" stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}M`} />
                  <RechartsTooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="bg-surface p-[10px] rounded-[8px] border border-border-default shadow-md text-[12px]">
                            <p className="font-semibold text-text-primary">{payload[0]?.payload.month}</p>
                            <p className="text-accent-primary font-medium">Actual: ${payload[0]?.value}M</p>
                            <p className="text-text-tertiary">Baseline: ${payload[1]?.value}M</p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area type="monotone" dataKey="spend" stroke="#4F46E5" strokeWidth={2} fillOpacity={1} fill="url(#spendGradient)" />
                  <Area type="monotone" dataKey="baseline" stroke="#A1A1AA" strokeWidth={1.5} strokeDasharray="4 4" fill="none" />
                </AreaChart>
              </ResponsiveContainer>
            </CardBody>
          </Card>

          <Card className="lg:col-span-4">
            <CardHeader
              title="Order Status Distribution"
              description={`${metrics.total_orders} live purchase orders`}
            />
            <CardBody className="h-[280px] flex flex-col justify-between">
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={orderStatusData} cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3} dataKey="value">
                      {orderStatusData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 gap-[8px] text-[12px] pt-[8px] border-t border-border-default">
                {orderStatusData.map((item) => (
                  <div key={item.name} className="flex items-center gap-[6px]">
                    <span className="w-[8px] h-[8px] rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                    <span className="text-text-secondary truncate">{item.name}</span>
                    <span className="text-text-primary font-medium ml-auto tabular-nums">{item.value}</span>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        </div>
      </StaggerItem>

      {/* ROW 3: TOP SUPPLIERS & LIVE ALERTS */}
      <StaggerItem>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
          <Card className="lg:col-span-6">
            <CardHeader
              title="Top Suppliers by Performance"
              description="Live database scores across quality, delivery, and cost"
              action={
                <Button variant="ghost" size="sm" onClick={() => navigate('/suppliers')}>
                  View All
                </Button>
              }
            />
            <div className="p-[16px] divide-y divide-border-default">
              {topSuppliers.map((s, idx) => (
                <div key={s.id} className="py-[12px] first:pt-0 last:pb-0 flex items-center justify-between gap-[16px]">
                  <div className="flex items-center gap-[12px] min-w-0">
                    <span className="text-[13px] font-mono text-text-tertiary w-[16px]">0{idx + 1}</span>
                    <div className="truncate">
                      <p
                        onClick={() => navigate(`/suppliers/${s.id}`)}
                        className="text-[14px] font-medium text-text-primary hover:text-accent-primary cursor-pointer truncate"
                      >
                        {s.name}
                      </p>
                      <p className="text-[12px] text-text-tertiary">{s.country} • {s.commodity}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-[16px] shrink-0 text-right">
                    <div className="w-[100px] hidden sm:block">
                      <div className="flex justify-between text-[11px] text-text-tertiary mb-[2px]">
                        <span>Quality</span>
                        <span className="tabular-nums font-medium text-text-primary">{s.quality_score}%</span>
                      </div>
                      <div className="w-full bg-subtle h-[5px] rounded-full overflow-hidden border border-border-default">
                        <div className="bg-semantic-success h-full rounded-full" style={{ width: `${s.quality_score}%` }} />
                      </div>
                    </div>
                    <Badge variant="neutral" size="sm">{s.tier}</Badge>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-6">
            <CardHeader
              title="Live Warehouse & Supply Alerts"
              description="Triggered automatically when stock crosses reorder thresholds or POs arrive"
            />
            <div className="p-[20px] space-y-[16px] max-h-[360px] overflow-y-auto">
              {notifications.slice(0, 6).map((evt) => {
                const borderColors: Record<string, string> = {
                  critical: 'border-l-semantic-danger',
                  warning: 'border-l-semantic-warning',
                  info: 'border-l-accent-primary',
                };
                return (
                  <div
                    key={evt.id}
                    onClick={() => navigate(evt.targetUrl || '/inventory')}
                    className={`pl-[14px] border-l-2 ${borderColors[evt.type] || 'border-l-border-strong'} space-y-[2px] cursor-pointer hover:bg-subtle/60 py-[6px] pr-[8px] rounded-r-[6px] transition-colors`}
                  >
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-semibold text-text-primary hover:text-accent-primary">{evt.title}</span>
                      <span className="text-text-tertiary flex items-center gap-[3px]">
                        <Clock size={11} /> {formatLocalDateTime(evt.createdAt)}
                      </span>
                    </div>
                    <p className="text-[13px] text-text-secondary leading-[18px]">{evt.message}</p>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </StaggerItem>

      {/* ROW 4: UPCOMING DELIVERIES */}
      <StaggerItem>
        <Card>
          <CardHeader
            title="Active Purchase Orders & Pending Receipts"
            description="Orders awaiting manager approval or warehouse goods receipt (GRN)"
            action={
              <Button variant="secondary" size="sm" onClick={() => navigate('/orders')}>
                Manage All Orders
              </Button>
            }
          />
          <div className="p-[20px]">
            <Table columns={upcomingColumns} data={upcomingOrders} keyExtractor={(o) => String(o.id)} />
          </div>
        </Card>
      </StaggerItem>
    </StaggerContainer>
  );
};
