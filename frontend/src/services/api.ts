import axios from 'axios';
import type { AuthUser, UserRole } from '../utils/permissions';

const runtimeEnv = (import.meta as ImportMeta & {
  env?: { DEV?: boolean; VITE_API_URL?: string };
}).env;

export const API_BASE_URL =
  runtimeEnv?.VITE_API_URL?.trim() || (runtimeEnv?.DEV ? 'http://127.0.0.1:8000' : '');

export const TOKEN_STORAGE_KEY = 'smartprocure_token';
export const USER_STORAGE_KEY = 'smartprocure_user';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
});

// Fast in-memory GET cache for instant dashboard switching (invalidated on any mutation)
const responseCache = new Map<string, { ts: number; data: any }>();
const CACHE_TTL_MS = 15000;

export function clearApiCache(): void {
  responseCache.clear();
}

async function cachedGet<T>(url: string): Promise<T> {
  const hit = responseCache.get(url);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
    return hit.data as T;
  }
  const { data } = await api.get<T>(url);
  responseCache.set(url, { ts: Date.now(), data });
  return data;
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 && !window.location.pathname.startsWith('/login')) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
    }
    return Promise.reject(error);
  },
);

export interface BackendInventoryItem {
  id: number;
  sku: string;
  item_code: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  reserved_stock: number;
  available_stock: number;
  reorder_level: number;
  max_capacity: number;
  unit_cost: number;
  total_value: number;
  warehouse_location: string;
  shelf_position: [number, number, number];
  turnover_rate: number;
  supplier_id: number | null;
  supplier_name: string | null;
  status: 'Healthy' | 'Low Stock' | 'Critical' | 'Overstock';
  last_updated: string | null;
}

export interface InventorySummary {
  total_skus: number;
  total_value: number;
  capacity_utilization_pct: number;
  low_stock_count: number;
  critical_count: number;
  avg_turnover: number;
}

export interface StockMovementRecord {
  id: number;
  inventory_id: number;
  sku: string;
  item_name: string;
  movement_type: 'INBOUND' | 'OUTBOUND' | 'ADJUSTMENT' | 'TRANSFER' | 'RETURN' | 'SCRAP';
  quantity: number;
  balance_before: number;
  balance_after: number;
  reference_type: string;
  reference_id: string;
  from_location: string;
  to_location: string;
  notes: string;
  performed_by: string;
  user_role: string;
  created_at: string | null;
}

export interface AuditLogRecord {
  id: number;
  user_email: string;
  user_name: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string | null;
}

export interface BackendPurchaseOrder {
  id: number;
  po_number: string;
  supplier_id: number;
  supplier_name: string;
  inventory_item_id: number | null;
  sku: string | null;
  commodity: string;
  item_description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total_amount: number;
  currency: string;
  status: 'pending' | 'approved' | 'in-transit' | 'delivered' | 'delayed' | 'cancelled';
  payment_terms: string;
  order_date: string | null;
  expected_delivery_date: string | null;
  actual_delivery_date: string | null;
  created_by: string;
  approved_by: string | null;
  received_by: string | null;
}

export interface BackendSupplier {
  id: number;
  name: string;
  country: string;
  city: string;
  industry: string;
  commodity: string;
  tier: string;
  status: string;
  contact_person: string;
  contact_email: string;
  phone: string;
  lead_time_days: number;
  annual_spend: number;
  certifications: string[];
  financial_rating: string;
  quality_score: number;
  delivery_score: number;
  cost_score: number;
  overall_score: number;
  risk_score: number;
  risk_tier: 'Low' | 'Medium' | 'High';
  financial_risk_score: number;
  geopolitical_risk_score: number;
  compliance_risk_score: number;
}

export const authApi = {
  async login(email: string, password: string): Promise<{ access_token: string; user: AuthUser }> {
    const form = new URLSearchParams();
    form.append('username', email);
    form.append('password', password);
    const { data } = await api.post('/api/auth/login', form, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return data;
  },
  async register(email: string, password: string, full_name: string, account_type = 'customer'): Promise<AuthUser> {
    const { data } = await api.post('/api/auth/register', { email, password, full_name, account_type });
    return data;
  },
  async me(): Promise<AuthUser> {
    const { data } = await api.get('/api/auth/me');
    return data;
  },
  async listUsers(): Promise<AuthUser[]> {
    const { data } = await api.get('/api/auth/users');
    return data;
  },
  async createUser(payload: {
    email: string;
    password: string;
    full_name: string;
    role: UserRole;
  }): Promise<AuthUser> {
    const { data } = await api.post('/api/auth/users', payload);
    return data;
  },
  async updateUserRole(
    userId: number,
    payload: { role?: UserRole; is_active?: boolean },
  ): Promise<AuthUser> {
    const { data } = await api.patch(`/api/auth/users/${userId}/role`, payload);
    return data;
  },
};

export const inventoryApi = {
  async list(): Promise<{ items: BackendInventoryItem[]; summary: InventorySummary }> {
    return cachedGet('/api/inventory/');
  },
  async create(payload: {
    item_code: string;
    name: string;
    category: string;
    unit: string;
    current_stock: number;
    reorder_level: number;
    max_capacity: number;
    unit_cost: number;
    warehouse_location: string;
    shelf_position?: [number, number, number];
    supplier_id?: number | null;
  }): Promise<BackendInventoryItem> {
    const { data } = await api.post('/api/inventory/', payload);
    clearApiCache();
    return data;
  },
  async update(
    itemId: number,
    payload: Partial<{
      name: string;
      category: string;
      reorder_level: number;
      max_capacity: number;
      unit_cost: number;
      warehouse_location: string;
      supplier_id: number | null;
    }>,
  ): Promise<BackendInventoryItem> {
    const { data } = await api.patch(`/api/inventory/${itemId}`, payload);
    clearApiCache();
    return data;
  },
  async move(
    itemId: number,
    payload: {
      movement_type: 'INBOUND' | 'OUTBOUND' | 'ADJUSTMENT' | 'TRANSFER' | 'RETURN' | 'SCRAP';
      quantity: number;
      to_location?: string;
      reference_id?: string;
      notes?: string;
    },
  ): Promise<BackendInventoryItem> {
    const { data } = await api.post(`/api/inventory/${itemId}/move`, payload);
    clearApiCache();
    return data;
  },
  async remove(itemId: number): Promise<void> {
    await api.delete(`/api/inventory/${itemId}`);
    clearApiCache();
  },
  async importCsv(file: File): Promise<{ created: number; updated: number; source: string }> {
    const form = new FormData();
    form.append('file', file);
    const { data } = await api.post('/api/inventory/import-csv', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    clearApiCache();
    return data;
  },
  async loadDataset(limit = 12): Promise<{ created: number; updated: number; source: string }> {
    const { data } = await api.post(`/api/inventory/load-dataset?limit=${limit}`);
    clearApiCache();
    return data;
  },
  async movements(itemId?: number): Promise<StockMovementRecord[]> {
    if (!itemId) return cachedGet('/api/inventory/movements');
    const { data } = await api.get('/api/inventory/movements', {
      params: { item_id: itemId },
    });
    return data;
  },
  async auditLogs(): Promise<AuditLogRecord[]> {
    return cachedGet('/api/inventory/audit-logs');
  },
};

export interface SmartPORecommendation {
  inventory_item_id: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  reorder_level: number;
  max_capacity: number;
  days_of_supply: number;
  recommended_qty: number;
  unit_cost: number;
  estimated_total: number;
  prophet_predicted_price: number;
  prophet_change_pct: number;
  prophet_action: string;
  recommended_supplier_id: number;
  recommended_supplier_name: string;
  supplier_score: number;
  supplier_risk_tier: string;
  ml_delay_probability: number;
  ml_expected_delay_days: number;
  priority: 'Critical' | 'High' | 'Opportunity';
  reason: string;
  existing_open_po: string | null;
  existing_open_po_id: number | null;
  existing_open_po_status: string | null;
}

export interface OverdueWatchdogReport {
  checked_at: string;
  ml_training_samples: number;
  overdue_purchase_orders: Array<{
    id: number;
    po_number: string;
    supplier_id: number;
    supplier_name: string;
    inventory_item_id: number | null;
    sku: string | null;
    item_name: string;
    current_stock: number | null;
    reorder_level: number | null;
    quantity: number;
    unit: string;
    status: string;
    expected_delivery_date: string | null;
    days_overdue: number;
    ml_delay_probability: number;
    ml_expected_delay_days: number;
    ml_risk_level: string;
    backup_supplier_name: string | null;
    backup_supplier_id: number | null;
  }>;
  overdue_sales_orders: Array<{
    id: number;
    so_number: string;
    customer_name: string;
    customer_email: string;
    inventory_item_id: number;
    sku: string;
    item_name: string;
    quantity: number;
    unit: string;
    status: string;
    delivery_status: string;
    delivery_partner_name: string;
    expected_delivery_date: string;
    days_overdue: number;
    ml_delay_probability: number;
    ml_expected_delay_days: number;
    ml_risk_level: string;
    stock_available: number;
  }>;
  ml_po_predictions: Array<{
    id: number;
    po_number: string;
    supplier_name: string;
    item_name: string;
    status: string;
    expected_delivery_date: string | null;
    days_overdue: number;
    ml_delay_probability: number;
    ml_expected_delay_days: number;
    ml_risk_level: string;
  }>;
  ml_so_predictions: Array<{
    id: number;
    so_number: string;
    customer_name: string;
    item_name: string;
    delivery_status: string;
    expected_delivery_date: string;
    days_overdue: number;
    ml_delay_probability: number;
    ml_expected_delay_days: number;
    ml_risk_level: string;
  }>;
  actions_taken: {
    pos_marked_delayed: string[];
    refill_pos_created: string[];
    customers_notified: string[];
    staff_alerts_created: number;
  };
}

export const ordersApi = {
  async list(): Promise<BackendPurchaseOrder[]> {
    return cachedGet('/api/purchase-orders/');
  },
  async smartRecommendations(): Promise<{ recommendations: SmartPORecommendation[]; ml_training_samples: number }> {
    const { data } = await api.get('/api/purchase-orders/smart-recommendations');
    return data;
  },
  async autoDraftSmart(skus?: string[]): Promise<{ created_count: number; orders: BackendPurchaseOrder[] }> {
    const { data } = await api.post('/api/purchase-orders/auto-draft-smart', skus ? { skus } : {});
    clearApiCache();
    return data;
  },
  async create(payload: {
    supplier_id: number;
    inventory_item_id?: number | null;
    commodity?: string;
    item_description: string;
    quantity: number;
    unit?: string;
    unit_price: number;
    payment_terms?: string;
  }): Promise<BackendPurchaseOrder> {
    const { data } = await api.post('/api/purchase-orders/', payload);
    clearApiCache();
    return data;
  },
  async update(
    poId: number,
    payload: Partial<{
      supplier_id: number;
      inventory_item_id: number | null;
      item_description: string;
      quantity: number;
      unit_price: number;
      payment_terms: string;
      expected_delivery_date: string;
    }>,
  ): Promise<BackendPurchaseOrder> {
    const { data } = await api.patch(`/api/purchase-orders/${poId}`, payload);
    clearApiCache();
    return data;
  },
  async remove(poId: number): Promise<void> {
    await api.delete(`/api/purchase-orders/${poId}`);
    clearApiCache();
  },
  async approve(poId: number): Promise<BackendPurchaseOrder> {
    const { data } = await api.post(`/api/purchase-orders/${poId}/approve`);
    clearApiCache();
    return data;
  },
  async dispatch(poId: number): Promise<BackendPurchaseOrder> {
    const { data } = await api.post(`/api/purchase-orders/${poId}/dispatch`);
    clearApiCache();
    return data;
  },
  async receive(poId: number): Promise<BackendPurchaseOrder> {
    const { data } = await api.post(`/api/purchase-orders/${poId}/receive`);
    clearApiCache();
    return data;
  },
  async cancel(poId: number): Promise<BackendPurchaseOrder> {
    const { data } = await api.post(`/api/purchase-orders/${poId}/cancel`);
    clearApiCache();
    return data;
  },
};

export const suppliersApi = {
  async list(): Promise<BackendSupplier[]> {
    return cachedGet('/api/suppliers/');
  },
  async get(id: number): Promise<BackendSupplier> {
    return cachedGet(`/api/suppliers/${id}`);
  },
  async create(payload: {
    name: string;
    country: string;
    city?: string;
    industry: string;
    commodity: string;
    tier?: string;
    contact_person?: string;
    contact_email?: string;
    lead_time_days?: number;
  }): Promise<BackendSupplier> {
    const { data } = await api.post('/api/suppliers/', payload);
    clearApiCache();
    return data;
  },
  async update(
    id: number,
    payload: Partial<{ status: string; tier: string; lead_time_days: number }>,
  ): Promise<BackendSupplier> {
    const { data } = await api.patch(`/api/suppliers/${id}`, payload);
    clearApiCache();
    return data;
  },
};

export const analyticsApi = {
  async dashboard(): Promise<{
    total_spend: number;
    active_suppliers: number;
    total_orders: number;
    high_risk_alerts: number;
    on_time_delivery: number;
    inventory_value: number;
    total_skus: number;
    low_stock_alerts: number;
    po_status_breakdown: Record<string, number>;
  }> {
    return cachedGet('/api/analytics/dashboard');
  },
  async notifications(customer_name?: string): Promise<
    { id: string; title: string; message: string; type: string; read: boolean; targetCustomer?: string; targetUrl?: string; createdAt: string }[]
  > {
    const { data } = await api.get('/api/analytics/notifications', {
      params: customer_name ? { customer_name } : undefined,
    });
    return data;
  },
  async overdueWatchdog(): Promise<OverdueWatchdogReport> {
    const { data } = await api.get('/api/analytics/overdue-watchdog');
    return data;
  },
  async executeOverdueWatchdog(): Promise<OverdueWatchdogReport> {
    const { data } = await api.post('/api/analytics/overdue-watchdog/execute');
    clearApiCache();
    return data;
  },
  async markNotificationRead(id: string): Promise<void> {
    await api.post(`/api/analytics/notifications/${id}/read`);
  },
  async createNotification(payload: {
    title: string;
    message: string;
    severity?: 'critical' | 'warning' | 'info';
  }): Promise<{ id: string; title: string; message: string; type: string; read: boolean; targetUrl?: string; createdAt: string }> {
    const { data } = await api.post('/api/analytics/notifications', payload);
    return data;
  },
  async forecastPrice(sku: string, periods = 90): Promise<{
    sku: string;
    name: string;
    unit: string;
    current_price: number;
    predicted_price: number;
    change_pct: number;
    recommendation: 'Buy Now' | 'Hold' | 'Wait' | 'Sell';
    series: { date: string; price: number | null; forecast: number | null; lowerBound: number | null; upperBound: number | null }[];
  }> {
    return cachedGet(`/api/analytics/forecasts/prices?sku=${encodeURIComponent(sku)}&periods=${periods}`);
  },
  async forecastSummary(): Promise<{
    sku: string;
    name: string;
    category: string;
    unit: string;
    current_price: number;
    predicted_price: number;
    change_pct: number;
    action: 'Buy Now' | 'Hold' | 'Wait' | 'Sell';
  }[]> {
    return cachedGet('/api/analytics/forecasts/summary');
  },
};

export interface BackendSalesOrder {
  id: number;
  so_number: string;
  customer_name: string;
  customer_email: string;
  inventory_item_id: number;
  sku: string;
  item_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total_amount: number;
  status: 'pending' | 'approved' | 'dispatched' | 'cancelled';
  delivery_partner_name: string;
  delivery_status: 'unassigned' | 'assigned' | 'picked_up' | 'in_transit' | 'out_for_delivery' | 'delivered';
  order_date: string | null;
  expected_delivery_date?: string | null;
  is_overdue?: boolean;
  dispatched_at: string | null;
  created_by: string;
  approved_by: string | null;
  dispatched_by: string | null;
}

export const salesOrdersApi = {
  async list(): Promise<BackendSalesOrder[]> {
    return cachedGet('/api/sales-orders/');
  },
  async create(payload: {
    customer_name: string;
    customer_email?: string;
    inventory_item_id: number;
    quantity: number;
  }): Promise<BackendSalesOrder> {
    const { data } = await api.post('/api/sales-orders/', payload);
    clearApiCache();
    return data;
  },
  async approve(soId: number): Promise<BackendSalesOrder> {
    const { data } = await api.post(`/api/sales-orders/${soId}/approve`);
    clearApiCache();
    return data;
  },
  async dispatch(soId: number): Promise<BackendSalesOrder> {
    const { data } = await api.post(`/api/sales-orders/${soId}/dispatch`);
    clearApiCache();
    return data;
  },
  async assignDelivery(soId: number, delivery_partner_name: string): Promise<BackendSalesOrder> {
    const { data } = await api.post(`/api/sales-orders/${soId}/assign-delivery`, { delivery_partner_name });
    clearApiCache();
    return data;
  },
  async updateDeliveryStatus(
    soId: number,
    delivery_status: 'assigned' | 'picked_up' | 'in_transit' | 'out_for_delivery' | 'delivered',
  ): Promise<BackendSalesOrder> {
    const { data } = await api.post(`/api/sales-orders/${soId}/delivery-status`, { delivery_status });
    clearApiCache();
    return data;
  },
  async cancel(soId: number): Promise<BackendSalesOrder> {
    const { data } = await api.post(`/api/sales-orders/${soId}/cancel`);
    clearApiCache();
    return data;
  },
  async updateExpectedDate(soId: number, expected_delivery_date: string): Promise<BackendSalesOrder> {
    const { data } = await api.patch(`/api/sales-orders/${soId}/expected-date`, { expected_delivery_date });
    clearApiCache();
    return data;
  },
  async remove(soId: number): Promise<void> {
    await api.delete(`/api/sales-orders/${soId}`);
    clearApiCache();
  },
};

export const copilotApi = {
  async chat(message: string): Promise<{
    reply: string;
    table: { headers: string[]; rows: string[][] } | null;
    action: { label: string; path: string } | null;
    mode?: string;
  }> {
    const { data } = await api.post('/api/copilot/chat', { message, context: {} });
    return data;
  },
};

export default api;
