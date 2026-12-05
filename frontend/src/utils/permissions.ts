export type UserRole =
  | 'admin'
  | 'procurement_manager'
  | 'warehouse_staff'
  | 'analyst'
  | 'viewer'
  | 'customer'
  | 'delivery_partner';

export interface AuthUser {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  permissions: string[];
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  procurement_manager: 'Manager',
  warehouse_staff: 'Warehouse',
  analyst: 'Analyst',
  viewer: 'Viewer',
  customer: 'Customer',
  delivery_partner: 'Delivery Partner',
};

export const ROLE_BADGE_VARIANTS: Record<
  UserRole,
  'info' | 'success' | 'warning' | 'danger' | 'neutral'
> = {
  admin: 'danger',
  procurement_manager: 'info',
  warehouse_staff: 'warning',
  analyst: 'success',
  viewer: 'neutral',
  customer: 'info',
  delivery_partner: 'warning',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  admin: 'Full access: users & roles, suppliers, inventory, POs, customer orders & deliveries.',
  procurement_manager: 'Manage suppliers, approve POs & customer orders, assign delivery partners & view analytics.',
  warehouse_staff: 'Manage warehouse SKUs, stock movements, receive POs (GRN) & dispatch deliveries.',
  analyst: 'Read-only operations with full analytics, forecasting, risk matrix & reports.',
  viewer: 'Read-only access to dashboards, inventory, orders & delivery tracking.',
  customer: 'Place product orders and track live order & delivery status.',
  delivery_partner: 'View assigned customer deliveries and update live delivery status.',
};

export function hasPermission(user: AuthUser | null, permission: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Array.isArray(user.permissions) && user.permissions.includes(permission);
}

export function hasAnyRole(user: AuthUser | null, roles: UserRole[]): boolean {
  if (!user) return false;
  return roles.includes(user.role);
}

export const ROLE_ALLOWED_PATHS: Record<UserRole, string[]> = {
  admin: [
    '/dashboard',
    '/suppliers',
    '/orders',
    '/inventory',
    '/customers',
    '/customer-portal',
    '/deliveries',
    '/analytics',
    '/forecasting',
    '/risk',
    '/copilot',
    '/settings',
    '/design-system',
  ],
  procurement_manager: [
    '/dashboard',
    '/suppliers',
    '/orders',
    '/inventory',
    '/customers',
    '/deliveries',
    '/analytics',
    '/forecasting',
    '/risk',
    '/copilot',
    '/settings',
  ],
  warehouse_staff: [
    '/dashboard',
    '/inventory',
    '/orders',
    '/customers',
    '/deliveries',
    '/suppliers',
    '/settings',
  ],
  analyst: [
    '/inventory',
    '/suppliers',
    '/analytics',
    '/forecasting',
    '/risk',
    '/copilot',
    '/settings',
  ],
  viewer: [
    '/dashboard',
    '/inventory',
    '/orders',
    '/customers',
    '/deliveries',
    '/suppliers',
    '/settings',
  ],
  customer: ['/customer-portal'],
  delivery_partner: ['/deliveries'],
};

export function getHomePathForRole(role?: UserRole | null): string {
  if (role === 'customer') return '/customer-portal';
  if (role === 'delivery_partner') return '/deliveries';
  if (role === 'analyst') return '/analytics';
  return '/dashboard';
}

export function canAccessRoute(user: AuthUser | null, path: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const base = '/' + (path.split('/').filter(Boolean)[0] || 'dashboard');
  const allowed = ROLE_ALLOWED_PATHS[user.role] || ['/dashboard'];
  return allowed.includes(base);
}
