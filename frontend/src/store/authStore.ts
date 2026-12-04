import { create } from 'zustand';
import { authApi, clearApiCache, TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from '../services/api';
import { AuthUser, hasPermission, UserRole } from '../utils/permissions';

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName: string, accountType?: 'customer' | 'viewer') => Promise<void>;
  demoLogin: (role: UserRole) => Promise<void>;
  refreshMe: () => Promise<void>;
  logout: () => void;
  can: (permission: string) => boolean;
}

const DEMO_CREDENTIALS: Record<UserRole, { email: string; password: string }> = {
  admin: { email: 'admin@smartprocure.ai', password: 'admin123' },
  procurement_manager: { email: 'manager@smartprocure.ai', password: 'manager123' },
  warehouse_staff: { email: 'warehouse@smartprocure.ai', password: 'warehouse123' },
  analyst: { email: 'analyst@smartprocure.ai', password: 'analyst123' },
  viewer: { email: 'viewer@smartprocure.ai', password: 'viewer123' },
  customer: { email: 'customer@smartprocure.ai', password: 'customer123' },
  delivery_partner: { email: 'delivery@smartprocure.ai', password: 'delivery123' },
};

function loadInitialUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

const initialToken = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_STORAGE_KEY) : null;
const initialUser = typeof window !== 'undefined' ? loadInitialUser() : null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: initialUser,
  token: initialToken,
  isAuthenticated: Boolean(initialToken && initialUser),
  isLoading: false,

  login: async (email: string, password: string) => {
    set({ isLoading: true });
    clearApiCache();
    try {
      const res = await authApi.login(email, password);
      localStorage.setItem(TOKEN_STORAGE_KEY, res.access_token);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(res.user));
      set({
        user: res.user,
        token: res.access_token,
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  register: async (email: string, password: string, fullName: string, accountType: 'customer' | 'viewer' = 'customer') => {
    set({ isLoading: true });
    clearApiCache();
    try {
      await authApi.register(email, password, fullName, accountType);
      const res = await authApi.login(email, password);
      localStorage.setItem(TOKEN_STORAGE_KEY, res.access_token);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(res.user));
      set({
        user: res.user,
        token: res.access_token,
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  demoLogin: async (role: UserRole) => {
    const creds = DEMO_CREDENTIALS[role];
    await get().login(creds.email, creds.password);
  },

  refreshMe: async () => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) return;
    try {
      const user = await authApi.me();
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
      set({ user, token, isAuthenticated: true });
    } catch {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      set({ user: null, token: null, isAuthenticated: false });
    }
  },

  logout: () => {
    clearApiCache();
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    set({ user: null, token: null, isAuthenticated: false });
  },

  can: (permission: string) => hasPermission(get().user, permission),
}));
