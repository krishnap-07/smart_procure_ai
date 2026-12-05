import React, { useEffect, useState, useRef, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { DataTable } from '../design-system/components/DataTable';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { Card, CardHeader, CardBody } from '../design-system/components/Card';
import { StatCard } from '../design-system/components/StatCard';
import { Modal } from '../design-system/components/Modal';
import { Input } from '../design-system/components/Input';
import { Select } from '../design-system/components/Select';
import { motion } from 'framer-motion';
import { ease, durations } from '../lib/motion/presets';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Box, Text, Line } from '@react-three/drei';
import {
  List,
  Box as BoxIcon,
  AlertCircle,
  RotateCcw,
  Layers,
  Warehouse,
  AlertTriangle,
  Clock,
  Plus,
  ArrowLeftRight,
  History,
  ShieldCheck,
  Trash2,
  BarChart3,
  BellRing,
  Upload,
  Download,
  Navigation,
  Flame,
} from 'lucide-react';
import { Column } from '../design-system/components/Table';
import { downloadCSV } from '../utils/exportData';
import { formatLocalDateTime } from '../utils/dateTime';
import {
  analyticsApi,
  AuditLogRecord,
  BackendInventoryItem,
  BackendSalesOrder,
  BackendSupplier,
  inventoryApi,
  InventorySummary,
  ordersApi,
  salesOrdersApi,
  StockMovementRecord,
  suppliersApi,
} from '../services/api';
import { useAuthStore } from '../store/authStore';
import { ROLE_LABELS } from '../utils/permissions';
import toast from 'react-hot-toast';
import { useNavigate, useSearchParams } from 'react-router-dom';

function getRackHeatmapMeta(item: BackendInventoryItem): {
  zone: 'Stockout Soon' | 'Slow-Moving' | 'Healthy';
  color: string;
  badgeVariant: 'danger' | 'warning' | 'success';
  daysLeft: number;
} {
  const dailyBurn = Math.max(0.5, (item.max_capacity * (item.turnover_rate || 6)) / 365);
  const daysLeft = Math.round(item.current_stock / dailyBurn);
  if (item.current_stock <= item.reorder_level || daysLeft <= 14) {
    return { zone: 'Stockout Soon', color: '#DC2626', badgeVariant: 'danger', daysLeft };
  }
  if ((item.turnover_rate || 6) < 6 || item.status === 'Overstock' || item.current_stock <= item.reorder_level * 1.35) {
    return { zone: 'Slow-Moving', color: '#D97706', badgeVariant: 'warning', daysLeft };
  }
  return { zone: 'Healthy', color: '#059669', badgeVariant: 'success', daysLeft };
}

const WarehouseShelf = ({
  item,
  position,
  onSelect,
  isSelected,
  colorMode,
  pickStep,
}: {
  item: BackendInventoryItem;
  position: [number, number, number];
  onSelect: (item: BackendInventoryItem) => void;
  isSelected: boolean;
  colorMode: 'heatmap' | 'category';
  pickStep?: number | null;
}) => {
  const [hovered, setHovered] = useState(false);
  const fillRatio = Math.min(1, item.max_capacity > 0 ? item.current_stock / item.max_capacity : 0.1);

  const colorMap: Record<string, string> = {
    'Steel & Metals': '#1E40AF',
    Aluminum: '#0E7490',
    Copper: '#B45309',
    Chemicals: '#15803D',
    Nickel: '#475569',
    Electronics: '#6B21A8',
    Semiconductors: '#6B21A8',
  };

  const heatmapMeta = getRackHeatmapMeta(item);
  const baseColor =
    colorMode === 'heatmap'
      ? heatmapMeta.color
      : item.status === 'Critical'
        ? '#DC2626'
        : colorMap[item.category] || '#57534E';
  const boxHeight = Math.max(0.25, fillRatio * 1.8);
  const isOnRoute = Boolean(pickStep && pickStep > 0);

  return (
    <group position={position}>
      <Box args={[1.6, 2.2, 1.2]} position={[0, 0, 0]}>
        <meshStandardMaterial
          color={isOnRoute ? '#4F46E5' : '#D6D3D1'}
          wireframe
          transparent
          opacity={isOnRoute ? 0.85 : 0.35}
        />
      </Box>

      {isOnRoute && (
        <mesh position={[0, -1.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.92, 1.18, 28]} />
          <meshBasicMaterial color="#4F46E5" transparent opacity={0.85} />
        </mesh>
      )}

      <Box
        args={[1.3, boxHeight, 0.9]}
        position={[0, -1.0 + boxHeight / 2, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(item);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        <meshStandardMaterial
          color={isSelected ? '#1E3A8A' : hovered ? '#2563EB' : baseColor}
          emissive={isOnRoute ? '#4F46E5' : baseColor}
          emissiveIntensity={isOnRoute ? 0.25 : 0.08}
          roughness={0.4}
        />
      </Box>

      <Text
        position={[0, 1.3, 0]}
        fontSize={0.22}
        color={isOnRoute ? '#4F46E5' : hovered || isSelected ? '#1E40AF' : '#57534E'}
        anchorX="center"
        anchorY="middle"
      >
        {isOnRoute ? `#${pickStep} • ${item.sku}` : item.sku}
      </Text>
    </group>
  );
};

export const Inventory: React.FC = () => {
  const { user, can } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const skuParam = searchParams.get('sku');
  const [viewMode, setViewMode] = useState<'3d' | 'table' | 'analysis' | 'movements' | 'audit'>('3d');
  const [items, setItems] = useState<BackendInventoryItem[]>([]);
  const [summary, setSummary] = useState<InventorySummary>({
    total_skus: 0,
    total_value: 0,
    capacity_utilization_pct: 0,
    low_stock_count: 0,
    critical_count: 0,
    avg_turnover: 0,
  });
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [suppliers, setSuppliers] = useState<BackendSupplier[]>([]);
  const [salesOrders, setSalesOrders] = useState<BackendSalesOrder[]>([]);
  const [colorMode, setColorMode] = useState<'heatmap' | 'category'>('heatmap');
  const [selectedPickSoId, setSelectedPickSoId] = useState<string>('all_approved');
  const [selectedItem, setSelectedItem] = useState<BackendInventoryItem | null>(null);
  const [loading, setLoading] = useState(true);

  const [isAddSkuOpen, setIsAddSkuOpen] = useState(false);
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  const [newSku, setNewSku] = useState({
    item_code: '',
    name: '',
    category: 'Steel & Metals',
    unit: 'MT',
    current_stock: 100,
    reorder_level: 50,
    max_capacity: 400,
    unit_cost: 850,
    warehouse_location: 'Zone C - Bay 3',
    supplier_id: '',
  });

  const [moveForm, setMoveForm] = useState({
    movement_type: 'INBOUND' as 'INBOUND' | 'OUTBOUND' | 'ADJUSTMENT' | 'TRANSFER' | 'RETURN' | 'SCRAP',
    quantity: 25,
    to_location: '',
    reference_id: '',
    notes: '',
  });

  const controlsRef = useRef<any>(null);

  const canWriteInventory = can('inventory:write');
  const canMoveInventory = can('inventory:move');
  const canDeleteInventory = can('inventory:delete');
  const canCreatePO = can('orders:create');
  const canViewAudit = can('audit:view');

  const fetchAll = useCallback(async () => {
    try {
      const [invRes, movRes, supRes, soList] = await Promise.all([
        inventoryApi.list(),
        inventoryApi.movements(),
        suppliersApi.list(),
        salesOrdersApi.list().catch(() => [] as BackendSalesOrder[]),
      ]);
      setItems(invRes.items);
      setSummary(invRes.summary);
      setMovements(movRes);
      setSuppliers(supRes);
      setSalesOrders(soList);
      setSelectedItem((prev) => {
        if (!invRes.items.length) return null;
        if (skuParam) {
          const matched = invRes.items.find((x) => x.sku.toLowerCase() === skuParam.toLowerCase());
          if (matched) return matched;
        }
        if (prev) {
          return invRes.items.find((x) => x.id === prev.id) || invRes.items[0];
        }
        return invRes.items[0];
      });
      if (canViewAudit) {
        const logs = await inventoryApi.auditLogs();
        setAuditLogs(logs);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to load live inventory data');
    } finally {
      setLoading(false);
    }
  }, [canViewAudit, skuParam]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const resetCamera = () => {
    controlsRef.current?.reset();
  };

  const handleCreateSku = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const idx = items.length;
      const col = (idx % 3) * 3 - 3;
      const row = Math.floor(idx / 3) * 2.8 - 2.5;
      const created = await inventoryApi.create({
        item_code: newSku.item_code,
        name: newSku.name,
        category: newSku.category,
        unit: newSku.unit,
        current_stock: Number(newSku.current_stock),
        reorder_level: Number(newSku.reorder_level),
        max_capacity: Number(newSku.max_capacity),
        unit_cost: Number(newSku.unit_cost),
        warehouse_location: newSku.warehouse_location,
        shelf_position: [col, 0, row],
        supplier_id: newSku.supplier_id ? Number(newSku.supplier_id) : null,
      });
      toast.success(`Registered SKU ${created.sku}`);
      setIsAddSkuOpen(false);
      setNewSku({
        item_code: '',
        name: '',
        category: 'Steel & Metals',
        unit: 'MT',
        current_stock: 100,
        reorder_level: 50,
        max_capacity: 400,
        unit_cost: 850,
        warehouse_location: 'Zone C - Bay 3',
        supplier_id: '',
      });
      await fetchAll();
      setSelectedItem(created);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not create SKU');
    }
  };

  const handleStockMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    try {
      const updated = await inventoryApi.move(selectedItem.id, {
        movement_type: moveForm.movement_type,
        quantity: Number(moveForm.quantity),
        to_location: moveForm.to_location || undefined,
        reference_id: moveForm.reference_id,
        notes: moveForm.notes,
      });
      toast.success(
        `${moveForm.movement_type} recorded for ${updated.sku} (New balance: ${updated.current_stock} ${updated.unit})`,
      );
      setIsMoveModalOpen(false);
      setMoveForm({ movement_type: 'INBOUND', quantity: 25, to_location: '', reference_id: '', notes: '' });
      await fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Stock movement rejected');
    }
  };

  const handleDraftReorderPO = async (item: BackendInventoryItem) => {
    const supplierId = item.supplier_id || suppliers[0]?.id;
    if (!supplierId) {
      toast.error('No supplier available to draft PO');
      return;
    }
    const orderQty = Math.max(50, Math.round(item.max_capacity - item.current_stock));
    try {
      const po = await ordersApi.create({
        supplier_id: supplierId,
        inventory_item_id: item.id,
        commodity: item.category,
        item_description: item.name,
        quantity: orderQty,
        unit: item.unit,
        unit_price: item.unit_cost,
      });
      toast.success(`Drafted replenishment ${po.po_number} (${orderQty} ${item.unit})`);
      navigate(`/orders?po=${po.po_number}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to draft replenishment PO');
    }
  };

  const handleDeleteSku = async (item: BackendInventoryItem) => {
    try {
      await inventoryApi.remove(item.id);
      toast.success(`Deleted SKU ${item.sku}`);
      setSelectedItem(null);
      await fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Delete failed');
    }
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const res = await inventoryApi.importCsv(file);
      toast.success(`Imported ${res.created} new & updated ${res.updated} SKUs from ${res.source}`);
      setIsImportModalOpen(false);
      await fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'CSV import failed');
    } finally {
      setImporting(false);
    }
  };

  const handleLoadBuiltinDataset = async () => {
    setImporting(true);
    try {
      const res = await inventoryApi.loadDataset(12);
      toast.success(`Loaded ${res.created} new & updated ${res.updated} SKUs from ${res.source}`);
      setIsImportModalOpen(false);
      await fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to load dataset');
    } finally {
      setImporting(false);
    }
  };

  const handleSendProductAlert = async (item: BackendInventoryItem) => {
    const severity =
      item.status === 'Critical' ? 'critical' : item.status === 'Low Stock' || item.status === 'Overstock' ? 'warning' : 'info';
    try {
      await analyticsApi.createNotification({
        title: `${item.status} Alert: ${item.sku}`,
        message: `${item.name} in ${item.warehouse_location} is at ${item.current_stock} ${item.unit} (Reorder: ${item.reorder_level} ${item.unit}, Max: ${item.max_capacity} ${item.unit}). Flagged by ${user?.full_name || 'Operator'}.`,
        severity,
      });
      toast.success(`Notification dispatched for ${item.sku}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to dispatch notification');
    }
  };

  // Compute ABC Classification & Days-of-Supply for Product Analysis
  const totalHoldingValue = items.reduce((acc, i) => acc + i.total_value, 0) || 1;
  const sortedByValue = [...items].sort((a, b) => b.total_value - a.total_value);
  let cumulative = 0;
  const abcClassMap = new Map<number, 'A' | 'B' | 'C'>();
  for (const it of sortedByValue) {
    cumulative += it.total_value;
    const pct = cumulative / totalHoldingValue;
    abcClassMap.set(it.id, pct <= 0.8 ? 'A' : pct <= 0.95 ? 'B' : 'C');
  }

  const columns: Column<BackendInventoryItem>[] = [
    {
      key: 'sku',
      header: 'SKU / Code',
      sortable: true,
      render: (i) => <span className="font-mono text-accent-primary font-medium">{i.sku}</span>,
    },
    {
      key: 'name',
      header: 'Material Name',
      sortable: true,
      render: (i) => <span className="font-medium text-text-primary">{i.name}</span>,
    },
    {
      key: 'category',
      header: 'Category',
      sortable: true,
      render: (i) => <span className="text-text-secondary">{i.category}</span>,
    },
    {
      key: 'current_stock',
      header: 'Stock / Capacity',
      align: 'right',
      sortable: true,
      render: (i) => (
        <span className="tabular-nums">
          <span className="font-semibold text-text-primary">{i.current_stock}</span> / {i.max_capacity} {i.unit}
        </span>
      ),
    },
    {
      key: 'warehouse_location',
      header: 'Bay Location',
      align: 'center',
      render: (i) => (
        <span className="px-[6px] py-[2px] bg-subtle rounded border border-border-default text-[12px] font-mono">
          {i.warehouse_location}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Stock Status',
      align: 'center',
      sortable: true,
      render: (i) => {
        const variants: Record<string, 'success' | 'warning' | 'danger' | 'info'> = {
          Healthy: 'success',
          'Low Stock': 'warning',
          Critical: 'danger',
          Overstock: 'info',
        };
        return (
          <Badge variant={variants[i.status] || 'neutral'} size="sm" dot>
            {i.status}
          </Badge>
        );
      },
    },
  ];

  const movementColumns: Column<StockMovementRecord>[] = [
    {
      key: 'created_at',
      header: 'Timestamp',
      render: (m) => (
        <span className="text-[12px] text-text-secondary tabular-nums">
          {formatLocalDateTime(m.created_at)}
        </span>
      ),
    },
    {
      key: 'sku',
      header: 'SKU',
      render: (m) => <span className="font-mono text-accent-primary font-medium">{m.sku}</span>,
    },
    {
      key: 'movement_type',
      header: 'Type',
      render: (m) => {
        const v: Record<string, 'success' | 'danger' | 'warning' | 'info' | 'neutral'> = {
          INBOUND: 'success',
          RETURN: 'success',
          OUTBOUND: 'warning',
          SCRAP: 'danger',
          ADJUSTMENT: 'info',
          TRANSFER: 'neutral',
        };
        return <Badge variant={v[m.movement_type] || 'neutral'} size="sm">{m.movement_type}</Badge>;
      },
    },
    {
      key: 'quantity',
      header: 'Added / Deducted',
      align: 'right',
      render: (m) => {
        const delta = m.balance_after - m.balance_before;
        if (m.movement_type === 'TRANSFER') {
          return <span className="text-[12px] text-text-secondary">Bay Transfer</span>;
        }
        if (delta > 0 || m.movement_type === 'INBOUND' || m.movement_type === 'RETURN') {
          const val = delta > 0 ? delta : m.quantity;
          return <span className="tabular-nums font-semibold text-semantic-success">+{val}</span>;
        }
        if (delta < 0 || m.movement_type === 'OUTBOUND' || m.movement_type === 'SCRAP') {
          const val = delta < 0 ? Math.abs(delta) : m.quantity;
          return <span className="tabular-nums font-semibold text-semantic-danger">-{val}</span>;
        }
        return <span className="tabular-nums font-medium text-text-primary">= {m.balance_after}</span>;
      },
    },
    {
      key: 'balance_after',
      header: 'Balance (Before → After)',
      align: 'right',
      render: (m) => (
        <span className="tabular-nums text-[12px] text-text-secondary">
          {m.balance_before} → <strong className="text-text-primary">{m.balance_after}</strong>
        </span>
      ),
    },
    {
      key: 'performed_by',
      header: 'Operator & Role',
      render: (m) => (
        <div className="text-[12px]">
          <div className="font-medium text-text-primary">{m.performed_by}</div>
          <div className="text-text-tertiary">{m.user_role}</div>
        </div>
      ),
    },
    {
      key: 'notes',
      header: 'Reference / Notes',
      render: (m) => (
        <span className="text-[12px] text-text-secondary">
          {m.reference_id ? `[${m.reference_id}] ` : ''}{m.notes || m.to_location || '—'}
        </span>
      ),
    },
  ];

  const auditColumns: Column<AuditLogRecord>[] = [
    {
      key: 'created_at',
      header: 'Time',
      render: (l) => (
        <span className="text-[12px] text-text-secondary tabular-nums">
          {formatLocalDateTime(l.created_at)}
        </span>
      ),
    },
    {
      key: 'user_name',
      header: 'User',
      render: (l) => (
        <div className="text-[12px]">
          <div className="font-medium text-text-primary">{l.user_name}</div>
          <div className="text-text-tertiary">{l.user_role}</div>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (l) => <Badge variant="info" size="sm">{l.action}</Badge>,
    },
    {
      key: 'entity_id',
      header: 'Target',
      render: (l) => <span className="font-mono text-[12px]">{l.entity_type}:{l.entity_id}</span>,
    },
    {
      key: 'details',
      header: 'Details',
      render: (l) => <span className="text-[12px] text-text-secondary">{l.details}</span>,
    },
  ];

  return (
    <div className="space-y-[20px]">
      <PageHeader
        title="Warehouse Inventory & Digital Twin"
        description="Live role-enforced warehouse stock control, atomic movement ledger, and 3D bay monitoring."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Inventory' }]}
        actions={
          <>
            <div className="relative flex items-center bg-subtle border border-border-default rounded-[8px] p-[2px] shadow-xs">
              {(
                [
                  { id: '3d', label: '3D Twin', icon: <BoxIcon size={14} /> },
                  { id: 'table', label: 'SKUs', icon: <List size={14} /> },
                  { id: 'analysis', label: 'Product Analysis', icon: <BarChart3 size={14} /> },
                  { id: 'movements', label: 'Transactions', icon: <History size={14} /> },
                  ...(canViewAudit ? [{ id: 'audit', label: 'Audit Log', icon: <ShieldCheck size={14} /> }] : []),
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setViewMode(tab.id as any)}
                  className={`relative z-10 flex items-center gap-[6px] px-[10px] py-[6px] rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer ${
                    viewMode === tab.id ? 'text-amber-800 font-semibold' : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {viewMode === tab.id && (
                    <motion.span
                      layoutId="inventoryViewModePill"
                      className="absolute inset-0 bg-white rounded-[6px] shadow-xs border border-border-default/60 -z-10"
                      transition={{ duration: durations.fast, ease: ease.out }}
                    />
                  )}
                  {tab.icon} <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {viewMode === '3d' && (
              <Button variant="secondary" size="sm" icon={<RotateCcw size={14} />} onClick={resetCamera}>
                Reset 3D
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              icon={<Download size={14} />}
              onClick={() => {
                downloadCSV(
                  'smartprocure_inventory.csv',
                  items.map((i) => ({
                    SKU: i.sku,
                    Name: i.name,
                    Category: i.category,
                    Location: i.warehouse_location,
                    Current_Stock: i.current_stock,
                    Unit: i.unit,
                    Reorder_Level: i.reorder_level,
                    Max_Capacity: i.max_capacity,
                    Unit_Cost_USD: i.unit_cost,
                    Total_Value_USD: i.total_value,
                    Status: i.status,
                  })),
                );
                toast.success('Inventory CSV downloaded');
              }}
            >
              Export CSV
            </Button>

            {canWriteInventory && (
              <>
                <Button variant="secondary" size="sm" icon={<Upload size={14} />} onClick={() => setIsImportModalOpen(true)}>
                  Import CSV
                </Button>
                <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setIsAddSkuOpen(true)}>
                  Add SKU
                </Button>
              </>
            )}
          </>
        }
      />

      {!canMoveInventory && (
        <div className="px-[14px] py-[10px] rounded-[8px] bg-subtle border border-border-default text-[12px] text-text-secondary flex items-center justify-between">
          <span>
            Signed in as <strong>{user ? ROLE_LABELS[user.role] : 'Viewer'}</strong>. Stock edits & warehouse movements require{' '}
            <strong>Warehouse Staff</strong> or <strong>System Admin</strong> role.
          </span>
        </div>
      )}

      {/* INVENTORY KPI ROW */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[16px]">
        <StatCard
          label="Tracked SKUs"
          countTo={summary.total_skus}
          accentColor="#D97706"
          trend={{ value: `$${(summary.total_value / 1000000).toFixed(2)}M`, direction: 'up', label: 'total holding value' }}
          sparklineData={[6, 6, 7, 7, 8, summary.total_skus || 8]}
          icon={<Layers size={18} className="text-amber-600" />}
        />
        <StatCard
          label="Warehouse Bay Capacity"
          countTo={summary.capacity_utilization_pct}
          decimals={1}
          formatter={(v) => `${v}%`}
          accentColor="#D97706"
          trend={{ value: 'Live DB', direction: 'neutral', label: 'across all bays' }}
          sparklineData={[62, 65, 68, 70, summary.capacity_utilization_pct]}
          icon={<Warehouse size={18} className="text-amber-600" />}
        />
        <StatCard
          label="Low / Critical Stock Alerts"
          countTo={summary.low_stock_count}
          accentColor="#B91C1C"
          trend={{ value: `${summary.critical_count} critical`, direction: summary.critical_count > 0 ? 'up' : 'down', label: 'below reorder point' }}
          sparklineData={[4, 3, 3, 2, summary.low_stock_count]}
          icon={<AlertTriangle size={18} className="text-semantic-danger" />}
        />
        <StatCard
          label="Avg Stock Turnover"
          countTo={summary.avg_turnover}
          decimals={1}
          formatter={(v) => `${v}x`}
          accentColor="#059669"
          trend={{ value: `${movements.length} txns`, direction: 'up', label: 'logged in ledger' }}
          sparklineData={[6.5, 7.0, 7.4, 7.8, summary.avg_turnover || 8]}
          icon={<Clock size={18} className="text-semantic-success" />}
        />
      </div>

      {loading ? (
        <div className="p-[40px] text-center text-text-secondary bg-white border border-border-default rounded-[12px]">
          Loading warehouse telemetry...
        </div>
      ) : viewMode === '3d' ? (() => {
        const total = Math.max(1, items.length);
        const cols = Math.max(4, Math.ceil(Math.sqrt(total)));
        const rows = Math.ceil(total / cols);
        const spacing = 3.0;
        const floorSize = Math.max(18, cols * spacing + 4, rows * spacing + 4);
        const dockPoint: [number, number, number] = [0, -0.92, floorSize / 2 - 1.5];

        const rackCoords = new Map<number, [number, number, number]>();
        items.forEach((item, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const x = (col - (cols - 1) / 2) * spacing;
          const z = (row - (rows - 1) / 2) * spacing;
          rackCoords.set(item.id, [x, 0, z]);
        });

        const approvedOrders = salesOrders.filter((so) => so.status === 'approved');
        const targetOrders =
          selectedPickSoId === 'none'
            ? []
            : selectedPickSoId === 'all_approved'
              ? approvedOrders
              : approvedOrders.filter((so) => String(so.id) === selectedPickSoId);

        const targetItemIds = Array.from(new Set(targetOrders.map((o) => o.inventory_item_id))).filter((id) =>
          rackCoords.has(id),
        );

        // Compute Nearest-Neighbor Shortest Pick-Path from Dispatch Dock
        const remaining = [...targetItemIds];
        const pickSequence: { item: BackendInventoryItem; pos: [number, number, number]; step: number }[] = [];
        let cursorX = dockPoint[0];
        let cursorZ = dockPoint[2];
        let totalMeters = 0;

        while (remaining.length > 0) {
          let bestIdx = 0;
          let bestDist = Infinity;
          remaining.forEach((itemId, idx) => {
            const p = rackCoords.get(itemId)!;
            const d = Math.hypot(p[0] - cursorX, p[2] - cursorZ);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = idx;
            }
          });
          const nextId = remaining.splice(bestIdx, 1)[0];
          const matchedItem = items.find((i) => i.id === nextId);
          const pos = rackCoords.get(nextId)!;
          totalMeters += bestDist;
          cursorX = pos[0];
          cursorZ = pos[2];
          if (matchedItem) {
            pickSequence.push({ item: matchedItem, pos, step: pickSequence.length + 1 });
          }
        }
        if (pickSequence.length > 0) {
          totalMeters += Math.hypot(dockPoint[0] - cursorX, dockPoint[2] - cursorZ);
        }

        const stepByItemId = new Map<number, number>(pickSequence.map((s) => [s.item.id, s.step]));
        const routePoints: [number, number, number][] =
          pickSequence.length > 0
            ? [
                dockPoint,
                ...pickSequence.map((s): [number, number, number] => [s.pos[0], -0.92, s.pos[2]]),
                dockPoint,
              ]
            : [];

        const heatmapCounts = {
          red: items.filter((i) => getRackHeatmapMeta(i).zone === 'Stockout Soon').length,
          amber: items.filter((i) => getRackHeatmapMeta(i).zone === 'Slow-Moving').length,
          green: items.filter((i) => getRackHeatmapMeta(i).zone === 'Healthy').length,
        };

        return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
          <div className="lg:col-span-8 bg-white border border-border-default rounded-[12px] shadow-xs overflow-hidden h-[580px] relative flex flex-col">
            <div className="p-[12px] px-[16px] border-b border-border-default bg-subtle/40 flex flex-wrap items-center justify-between gap-[10px] z-10">
              <div>
                <span className="text-[13px] font-semibold text-text-primary">
                  3D Stockout Heatmap & Shortest Pick-Path
                </span>
                <div className="flex flex-wrap items-center gap-[10px] text-[11px] text-text-secondary mt-[2px]">
                  {colorMode === 'heatmap' ? (
                    <>
                      <span className="flex items-center gap-[4px]"><span className="w-[8px] h-[8px] rounded-full bg-[#DC2626]" /> Stockout Soon ({heatmapCounts.red})</span>
                      <span className="flex items-center gap-[4px]"><span className="w-[8px] h-[8px] rounded-full bg-[#D97706]" /> Slow-Moving ({heatmapCounts.amber})</span>
                      <span className="flex items-center gap-[4px]"><span className="w-[8px] h-[8px] rounded-full bg-[#059669]" /> Healthy ({heatmapCounts.green})</span>
                    </>
                  ) : (
                    <span>Showing Material Category Colors</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-[8px]">
                <button
                  type="button"
                  onClick={() => setColorMode((m) => (m === 'heatmap' ? 'category' : 'heatmap'))}
                  className={`flex items-center gap-[5px] px-[10px] py-[5px] rounded-[6px] text-[11px] font-medium border transition-colors cursor-pointer ${
                    colorMode === 'heatmap'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-white text-text-secondary border-border-default'
                  }`}
                >
                  <Flame size={12} />
                  {colorMode === 'heatmap' ? 'Heatmap: Risk/Velocity' : 'Color: Category'}
                </button>

                <div className="flex items-center gap-[5px] bg-white border border-border-default rounded-[6px] px-[8px] py-[4px]">
                  <Navigation size={12} className="text-accent-primary shrink-0" />
                  <select
                    value={selectedPickSoId}
                    onChange={(e) => setSelectedPickSoId(e.target.value)}
                    className="text-[11px] font-medium text-text-primary bg-transparent focus:outline-none max-w-[200px]"
                  >
                    <option value="all_approved">
                      Pick Path: All Approved SOs ({approvedOrders.length})
                    </option>
                    <option value="none">Hide Pick Path</option>
                    {approvedOrders.map((so) => (
                      <option key={so.id} value={String(so.id)}>
                        {so.so_number} • {so.customer_name} ({so.sku})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex-1 w-full h-full bg-[#F5F5F4] relative">
              <Canvas camera={{ position: [9, 9, 12], fov: 44 }}>
                <ambientLight intensity={0.75} />
                <directionalLight position={[12, 18, 12]} intensity={0.85} />

                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.1, 0]}>
                  <planeGeometry args={[floorSize, floorSize]} />
                  <meshStandardMaterial color="#E7E5E4" />
                </mesh>
                <gridHelper args={[floorSize, Math.round(floorSize), '#D6D3D1', '#E7E5E4']} position={[0, -1.09, 0]} />

                {/* Staging / Dispatch Dock */}
                <group position={[dockPoint[0], -1.04, dockPoint[2]]}>
                  <Box args={[3.2, 0.12, 1.4]}>
                    <meshStandardMaterial color="#4F46E5" opacity={0.88} transparent />
                  </Box>
                  <Text position={[0, 0.25, 0]} fontSize={0.24} color="#312E81" anchorX="center" anchorY="middle">
                    DISPATCH DOCK
                  </Text>
                </group>

                {/* Shortest Pick-Path 3D Line & Waypoints */}
                {routePoints.length >= 2 && (
                  <>
                    <Line points={routePoints} color="#4F46E5" lineWidth={3.5} />
                    {pickSequence.map((s) => (
                      <mesh key={`wp-${s.item.id}`} position={[s.pos[0], -0.9, s.pos[2]]}>
                        <sphereGeometry args={[0.2, 16, 16]} />
                        <meshStandardMaterial color="#4F46E5" emissive="#4F46E5" emissiveIntensity={0.6} />
                      </mesh>
                    ))}
                  </>
                )}

                {items.map((item) => {
                  const pos = rackCoords.get(item.id) || [0, 0, 0];
                  return (
                    <WarehouseShelf
                      key={item.id}
                      item={item}
                      position={pos}
                      onSelect={(it) => setSelectedItem(it)}
                      isSelected={selectedItem?.id === item.id}
                      colorMode={colorMode}
                      pickStep={stepByItemId.get(item.id) || null}
                    />
                  );
                })}

                <OrbitControls
                  ref={controlsRef}
                  maxPolarAngle={Math.PI / 2.1}
                  minDistance={4}
                  maxDistance={Math.max(26, floorSize * 1.4)}
                />
              </Canvas>

              {pickSequence.length > 0 && (
                <div className="absolute bottom-3 left-3 z-10 bg-white/95 backdrop-blur border border-indigo-200 rounded-[10px] px-[12px] py-[8px] shadow-md max-w-[340px]">
                  <div className="flex items-center justify-between gap-[12px] text-[11px] font-semibold text-indigo-800">
                    <span className="flex items-center gap-[5px]">
                      <Navigation size={12} /> Shortest Pick Path ({pickSequence.length} stop{pickSequence.length > 1 ? 's' : ''})
                    </span>
                    <span className="font-mono text-indigo-600">{(totalMeters * 2.5).toFixed(1)} m</span>
                  </div>
                  <div className="text-[11px] text-text-secondary mt-[4px] leading-relaxed">
                    Dock → {pickSequence.map((s) => `#${s.step} ${s.item.sku}`).join(' → ')} → Dock
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-4">
            {selectedItem ? (
              <Card className="h-full">
                <CardHeader
                  title={selectedItem.name}
                  description={`Location: ${selectedItem.warehouse_location}`}
                  action={
                    <Badge
                      variant={
                        selectedItem.status === 'Healthy'
                          ? 'success'
                          : selectedItem.status === 'Critical'
                            ? 'danger'
                            : selectedItem.status === 'Overstock'
                              ? 'info'
                              : 'warning'
                      }
                      size="sm"
                      dot
                    >
                      {selectedItem.status}
                    </Badge>
                  }
                />
                <CardBody className="space-y-[16px]">
                  <div>
                    <div className="flex justify-between text-[12px] text-text-tertiary mb-[4px]">
                      <span>Capacity Utilization</span>
                      <span className="tabular-nums font-semibold text-text-primary">
                        {Math.min(100, (selectedItem.current_stock / selectedItem.max_capacity) * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="w-full bg-subtle h-[8px] rounded-full overflow-hidden border border-border-default">
                      <div
                        className={`h-full rounded-full ${
                          selectedItem.current_stock <= selectedItem.reorder_level
                            ? 'bg-semantic-danger'
                            : 'bg-accent-primary'
                        }`}
                        style={{
                          width: `${Math.min(100, (selectedItem.current_stock / selectedItem.max_capacity) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-[12px] p-[12px] bg-subtle rounded-[8px] border border-border-default text-[13px]">
                    <div>
                      <span className="text-[11px] text-text-tertiary">Current Stock</span>
                      <div className="text-[16px] font-semibold text-text-primary tabular-nums mt-[2px]">
                        {selectedItem.current_stock} {selectedItem.unit}
                      </div>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-tertiary">Reorder Point</span>
                      <div className="text-[16px] font-semibold text-text-primary tabular-nums mt-[2px]">
                        {selectedItem.reorder_level} {selectedItem.unit}
                      </div>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-tertiary">Unit Cost</span>
                      <div className="text-[16px] font-semibold text-text-primary tabular-nums mt-[2px]">
                        ${selectedItem.unit_cost}/{selectedItem.unit}
                      </div>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-tertiary">Holding Value</span>
                      <div className="text-[16px] font-semibold text-text-primary tabular-nums mt-[2px]">
                        ${selectedItem.total_value.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-[6px] text-[12px]">
                    <div className="flex justify-between py-[4px] border-b border-border-default">
                      <span className="text-text-tertiary">SKU Code</span>
                      <span className="font-mono text-text-primary font-medium">{selectedItem.sku}</span>
                    </div>
                    <div className="flex justify-between py-[4px] border-b border-border-default">
                      <span className="text-text-tertiary">Primary Supplier</span>
                      <span className="text-text-primary">{selectedItem.supplier_name || 'Unassigned'}</span>
                    </div>
                    <div className="flex justify-between py-[4px] border-b border-border-default">
                      <span className="text-text-tertiary">Available (Unreserved)</span>
                      <span className="text-text-primary font-medium">
                        {selectedItem.available_stock} {selectedItem.unit}
                      </span>
                    </div>
                    <div className="flex justify-between py-[4px] border-b border-border-default">
                      <span className="text-text-tertiary">Heatmap Risk / Est. Supply</span>
                      <span className="font-medium">
                        <Badge variant={getRackHeatmapMeta(selectedItem).badgeVariant} size="sm">
                          {getRackHeatmapMeta(selectedItem).zone} (~{getRackHeatmapMeta(selectedItem).daysLeft}d)
                        </Badge>
                      </span>
                    </div>
                  </div>

                  {selectedItem.current_stock <= selectedItem.reorder_level && (
                    <div className="p-[10px] bg-semantic-danger-bg border border-rose-200 rounded-[8px] flex items-start gap-[8px] text-[12px] text-semantic-danger">
                      <AlertCircle size={16} className="shrink-0 mt-[2px]" />
                      <div>
                        <span className="font-semibold">Replenishment Triggered</span>
                        <p className="mt-[2px]">Stock is at or below reorder threshold.</p>
                      </div>
                    </div>
                  )}

                  <div className="space-y-[8px]">
                    {canMoveInventory && (
                      <Button
                        variant="primary"
                        size="md"
                        className="w-full"
                        icon={<ArrowLeftRight size={14} />}
                        onClick={() => {
                          setMoveForm({
                            movement_type: 'OUTBOUND',
                            quantity: 20,
                            to_location: selectedItem.warehouse_location,
                            reference_id: '',
                            notes: '',
                          });
                          setIsMoveModalOpen(true);
                        }}
                      >
                        Record Stock Movement
                      </Button>
                    )}

                    {canCreatePO && (
                      <Button
                        variant="secondary"
                        size="md"
                        className="w-full"
                        onClick={() => handleDraftReorderPO(selectedItem)}
                      >
                        {user?.role === 'warehouse_staff' ? 'Request Fillup (To Manager)' : 'Draft Replenishment PO'}
                      </Button>
                    )}

                    {canDeleteInventory && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full text-semantic-danger hover:bg-semantic-danger-bg"
                        icon={<Trash2 size={13} />}
                        onClick={() => handleDeleteSku(selectedItem)}
                      >
                        Delete SKU (Admin)
                      </Button>
                    )}
                  </div>
                </CardBody>
              </Card>
            ) : (
              <div className="h-full flex items-center justify-center p-[24px] text-center text-text-tertiary bg-white border border-border-default rounded-[12px]">
                Select any pallet bay to inspect stock specifications.
              </div>
            )}
          </div>
        </div>
        );
      })() : viewMode === 'table' ? (
        <DataTable
          columns={columns}
          data={items}
          keyExtractor={(i) => String(i.id)}
          searchableKey="name"
          searchPlaceholder="Search inventory by material name..."
          onRowClick={(i) => {
            setSelectedItem(i);
            setViewMode('3d');
          }}
          pageSize={10}
        />
      ) : viewMode === 'analysis' ? (
        <Card>
          <CardHeader
            title="Product-Level Inventory & ABC Value Analysis"
            description="Days-of-supply estimates, reorder gaps, ABC value tiers, and one-click manager alert dispatch."
          />
          <div className="p-[16px] overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-subtle border-b border-border-default text-text-secondary text-[12px]">
                <tr>
                  <th className="p-[10px]">SKU / Product</th>
                  <th className="p-[10px] text-center">ABC Tier</th>
                  <th className="p-[10px] text-right">Stock / Reorder</th>
                  <th className="p-[10px] text-right">Est. Days Left</th>
                  <th className="p-[10px] text-right">Recommended Action</th>
                  <th className="p-[10px] text-right">Notify / Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {sortedByValue.map((item) => {
                  const abc = abcClassMap.get(item.id) || 'C';
                  const dailyBurn = Math.max(0.5, (item.max_capacity * (item.turnover_rate || 6)) / 365);
                  const daysLeft = Math.round(item.current_stock / dailyBurn);
                  const reorderQty = Math.max(0, Math.round(item.max_capacity * 0.8 - item.current_stock));
                  return (
                    <tr key={item.id} className="hover:bg-subtle/50">
                      <td className="p-[12px]">
                        <div className="font-mono text-accent-primary font-medium text-[12px]">{item.sku}</div>
                        <div className="font-medium text-text-primary">{item.name}</div>
                        <div className="text-[11px] text-text-tertiary">${item.total_value.toLocaleString()} holding value</div>
                      </td>
                      <td className="p-[12px] text-center">
                        <Badge variant={abc === 'A' ? 'danger' : abc === 'B' ? 'warning' : 'neutral'} size="sm">
                          Class {abc}
                        </Badge>
                      </td>
                      <td className="p-[12px] text-right tabular-nums">
                        <span className="font-semibold">{item.current_stock}</span> / {item.reorder_level} {item.unit}
                      </td>
                      <td className="p-[12px] text-right tabular-nums">
                        <span className={daysLeft <= 14 ? 'text-semantic-danger font-semibold' : 'text-text-primary'}>
                          ~{daysLeft}d
                        </span>
                      </td>
                      <td className="p-[12px] text-right text-[12px]">
                        {item.status === 'Critical' || item.status === 'Low Stock' ? (
                          <span className="text-semantic-danger font-medium">Restock +{reorderQty} {item.unit}</span>
                        ) : item.status === 'Overstock' ? (
                          <span className="text-amber-700 font-medium">Pause POs / Transfer</span>
                        ) : (
                          <span className="text-semantic-success font-medium">Optimal</span>
                        )}
                      </td>
                      <td className="p-[12px] text-right">
                        <div className="flex items-center justify-end gap-[6px]">
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={<BellRing size={13} />}
                            onClick={() => handleSendProductAlert(item)}
                          >
                            Notify
                          </Button>
                          {canCreatePO && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleDraftReorderPO(item)}
                            >
                              {user?.role === 'warehouse_staff' ? 'Request Fillup' : 'Reorder PO'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : viewMode === 'movements' ? (
        <div className="space-y-[14px]">
          {(() => {
            const totalAdded = movements.reduce((acc, m) => {
              const d = m.balance_after - m.balance_before;
              return acc + (d > 0 ? d : m.movement_type === 'INBOUND' || m.movement_type === 'RETURN' ? m.quantity : 0);
            }, 0);
            const totalDeducted = movements.reduce((acc, m) => {
              const d = m.balance_after - m.balance_before;
              return acc + (d < 0 ? Math.abs(d) : m.movement_type === 'OUTBOUND' || m.movement_type === 'SCRAP' ? m.quantity : 0);
            }, 0);
            const net = Math.round((totalAdded - totalDeducted) * 100) / 100;
            return (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-[12px] bg-white p-[14px] rounded-[10px] border border-border-default items-center">
                <div>
                  <span className="text-[11px] text-text-tertiary uppercase">Total Stock Added</span>
                  <div className="text-[18px] font-semibold text-semantic-success tabular-nums">+{totalAdded.toLocaleString()}</div>
                </div>
                <div>
                  <span className="text-[11px] text-text-tertiary uppercase">Total Stock Deducted</span>
                  <div className="text-[18px] font-semibold text-semantic-danger tabular-nums">-{totalDeducted.toLocaleString()}</div>
                </div>
                <div>
                  <span className="text-[11px] text-text-tertiary uppercase">Net Stock Change</span>
                  <div className="text-[18px] font-semibold text-text-primary tabular-nums">{net >= 0 ? `+${net}` : net}</div>
                </div>
                <div className="flex sm:justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Download size={14} />}
                    onClick={() => {
                      downloadCSV(
                        'smartprocure_inventory_transactions.csv',
                        movements.map((m) => ({
                          Time: formatLocalDateTime(m.created_at),
                          SKU: m.sku,
                          Item: m.item_name,
                          Type: m.movement_type,
                          Delta: m.balance_after - m.balance_before,
                          Before: m.balance_before,
                          After: m.balance_after,
                          Operator: m.performed_by,
                          Role: m.user_role,
                          Reference: m.reference_id,
                          Notes: m.notes,
                        })),
                      );
                      toast.success('Transactions CSV downloaded');
                    }}
                  >
                    Export Transactions
                  </Button>
                </div>
              </div>
            );
          })()}

          <DataTable
            columns={movementColumns}
            data={movements}
            keyExtractor={(m) => String(m.id)}
            searchableKey="sku"
            searchPlaceholder="Filter transactions by SKU..."
            pageSize={12}
          />
        </div>
      ) : (
        <DataTable
          columns={auditColumns}
          data={auditLogs}
          keyExtractor={(l) => String(l.id)}
          searchableKey="action"
          searchPlaceholder="Filter audit log by action..."
          pageSize={12}
        />
      )}

      {/* ADD SKU MODAL */}
      <Modal
        isOpen={isAddSkuOpen}
        onClose={() => setIsAddSkuOpen(false)}
        title="Register New Warehouse SKU"
        description="Adds a new tracked material to the database and 3D warehouse floor."
      >
        <form onSubmit={handleCreateSku} className="space-y-[14px]">
          <div className="grid grid-cols-2 gap-[12px]">
            <Input
              label="SKU Code"
              required
              placeholder="e.g. RBR-NAT-210"
              value={newSku.item_code}
              onChange={(e) => setNewSku({ ...newSku, item_code: e.target.value })}
            />
            <Input
              label="Bay Location"
              required
              value={newSku.warehouse_location}
              onChange={(e) => setNewSku({ ...newSku, warehouse_location: e.target.value })}
            />
          </div>
          <Input
            label="Material Name"
            required
            placeholder="e.g. Industrial Natural Rubber Sheet"
            value={newSku.name}
            onChange={(e) => setNewSku({ ...newSku, name: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-[12px]">
            <Select
              label="Category"
              value={newSku.category}
              onChange={(e) => setNewSku({ ...newSku, category: e.target.value })}
              options={[
                { label: 'Steel & Metals', value: 'Steel & Metals' },
                { label: 'Aluminum', value: 'Aluminum' },
                { label: 'Copper', value: 'Copper' },
                { label: 'Chemicals', value: 'Chemicals' },
                { label: 'Nickel', value: 'Nickel' },
                { label: 'Semiconductors', value: 'Semiconductors' },
              ]}
            />
            <Input
              label="Unit"
              value={newSku.unit}
              onChange={(e) => setNewSku({ ...newSku, unit: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-4 gap-[10px]">
            <Input
              label="Opening Qty"
              type="number"
              required
              value={newSku.current_stock}
              onChange={(e) => setNewSku({ ...newSku, current_stock: Number(e.target.value) })}
            />
            <Input
              label="Reorder Pt"
              type="number"
              required
              value={newSku.reorder_level}
              onChange={(e) => setNewSku({ ...newSku, reorder_level: Number(e.target.value) })}
            />
            <Input
              label="Max Cap"
              type="number"
              required
              value={newSku.max_capacity}
              onChange={(e) => setNewSku({ ...newSku, max_capacity: Number(e.target.value) })}
            />
            <Input
              label="Unit Cost $"
              type="number"
              required
              value={newSku.unit_cost}
              onChange={(e) => setNewSku({ ...newSku, unit_cost: Number(e.target.value) })}
            />
          </div>
          <Select
            label="Primary Supplier"
            value={newSku.supplier_id}
            onChange={(e) => setNewSku({ ...newSku, supplier_id: e.target.value })}
            options={[
              { label: 'Select supplier (optional)', value: '' },
              ...suppliers.map((s) => ({ label: s.name, value: String(s.id) })),
            ]}
          />
          <div className="flex justify-end gap-[10px] pt-[8px]">
            <Button type="button" variant="secondary" onClick={() => setIsAddSkuOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create SKU
            </Button>
          </div>
        </form>
      </Modal>

      {/* STOCK MOVEMENT MODAL */}
      <Modal
        isOpen={isMoveModalOpen}
        onClose={() => setIsMoveModalOpen(false)}
        title={selectedItem ? `Stock Movement — ${selectedItem.sku}` : 'Record Stock Movement'}
        description={
          selectedItem
            ? `Current: ${selectedItem.current_stock} ${selectedItem.unit} (Available: ${selectedItem.available_stock} ${selectedItem.unit})`
            : ''
        }
      >
        <form onSubmit={handleStockMove} className="space-y-[14px]">
          <Select
            label="Movement Type"
            value={moveForm.movement_type}
            onChange={(e) =>
              setMoveForm({
                ...moveForm,
                movement_type: e.target.value as any,
              })
            }
            options={[
              { label: 'INBOUND (Add Stock / Receipt)', value: 'INBOUND' },
              { label: 'OUTBOUND (Issue / Dispatch Stock)', value: 'OUTBOUND' },
              { label: 'ADJUSTMENT (Cycle Count Set Balance)', value: 'ADJUSTMENT' },
              { label: 'TRANSFER (Relocate Warehouse Bay)', value: 'TRANSFER' },
              { label: 'RETURN (Customer / Line Return)', value: 'RETURN' },
              { label: 'SCRAP (Damaged / Write-Off)', value: 'SCRAP' },
            ]}
          />

          {moveForm.movement_type !== 'TRANSFER' && (
            <Input
              label={moveForm.movement_type === 'ADJUSTMENT' ? 'Counted Physical Stock Balance' : 'Quantity'}
              type="number"
              required
              value={moveForm.quantity}
              onChange={(e) => setMoveForm({ ...moveForm, quantity: Number(e.target.value) })}
            />
          )}

          {moveForm.movement_type === 'TRANSFER' && (
            <Input
              label="Destination Bay Location"
              required
              placeholder="e.g. Zone B - Bay 4"
              value={moveForm.to_location}
              onChange={(e) => setMoveForm({ ...moveForm, to_location: e.target.value })}
            />
          )}

          <Input
            label="Reference ID (Optional)"
            placeholder="e.g. WO-4402 or CYCLE-Q4"
            value={moveForm.reference_id}
            onChange={(e) => setMoveForm({ ...moveForm, reference_id: e.target.value })}
          />

          <Input
            label="Operator Notes"
            placeholder="Reason for stock movement..."
            value={moveForm.notes}
            onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })}
          />

          <div className="flex justify-end gap-[10px] pt-[8px]">
            <Button type="button" variant="secondary" onClick={() => setIsMoveModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Confirm & Log Movement
            </Button>
          </div>
        </form>
      </Modal>

      {/* IMPORT REAL-WORLD CSV DATASET MODAL */}
      <Modal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title="Import Real-World Inventory Dataset"
        description="Upload a custom .csv file or load global commodity inventory records into your live warehouse."
      >
        <div className="space-y-[16px]">
          <div className="p-[14px] rounded-[10px] bg-subtle border border-border-default space-y-[8px]">
            <div className="text-[13px] font-semibold text-text-primary">Option 1: Upload Your CSV File</div>
            <p className="text-[12px] text-text-secondary">
              Supports columns: <code>sku</code> (or <code>item_id</code>), <code>name</code> (or <code>item_name</code>), <code>category</code>, <code>current_stock</code> (or <code>on_hand</code>), <code>reorder_level</code>, <code>unit_cost</code>, <code>warehouse_location</code>.
            </p>
            <input
              type="file"
              accept=".csv"
              disabled={importing}
              onChange={handleCsvFileUpload}
              className="block w-full text-[12px] text-text-secondary file:mr-[12px] file:py-[6px] file:px-[12px] file:rounded-[6px] file:border file:border-border-default file:bg-white file:text-text-primary file:font-medium hover:file:bg-subtle cursor-pointer"
            />
          </div>

          <div className="p-[14px] rounded-[10px] bg-accent-subtle/50 border border-blue-200 space-y-[8px]">
            <div className="text-[13px] font-semibold text-text-primary">Option 2: Load Enterprise Commodity Dataset</div>
            <p className="text-[12px] text-text-secondary">
              Imports 12 multi-country industrial commodity SKUs from <code>inventory_levels.csv</code> directly into the database & 3D floor plan.
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={importing}
              onClick={handleLoadBuiltinDataset}
            >
              Load 12 Enterprise SKUs
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
