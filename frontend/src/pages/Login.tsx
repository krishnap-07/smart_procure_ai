import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { Button } from '../design-system/components/Button';
import { Input } from '../design-system/components/Input';
import { Badge } from '../design-system/components/Badge';
import { Lock, ArrowRight } from 'lucide-react';
import { getHomePathForRole, ROLE_BADGE_VARIANTS, ROLE_DESCRIPTIONS, ROLE_LABELS, UserRole } from '../utils/permissions';
import toast from 'react-hot-toast';

const TEAM_ACCOUNTS: { role: UserRole; name: string; email: string }[] = [
  { role: 'admin', name: 'Krishna', email: 'admin@smartprocure.ai' },
  { role: 'procurement_manager', name: 'Aditya', email: 'manager@smartprocure.ai' },
  { role: 'warehouse_staff', name: 'Vedant', email: 'warehouse@smartprocure.ai' },
  { role: 'analyst', name: 'Siddhant', email: 'analyst@smartprocure.ai' },
  { role: 'viewer', name: 'Rahul', email: 'viewer@smartprocure.ai' },
  { role: 'customer', name: 'Rohan Sharma', email: 'customer@smartprocure.ai' },
  { role: 'delivery_partner', name: 'Arjun Verma', email: 'delivery@smartprocure.ai' },
];

export const Login: React.FC = () => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [accountType, setAccountType] = useState<'customer' | 'viewer'>('customer');
  const [email, setEmail] = useState('admin@smartprocure.ai');
  const [password, setPassword] = useState('admin123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { login, register, demoLogin } = useAuthStore();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register(email.trim(), password, fullName.trim() || email.split('@')[0], accountType);
      }
      toast.success('Signed in');
      const current = useAuthStore.getState().user;
      navigate(getHomePathForRole(current?.role));
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleRoleSignIn = async (role: UserRole, name: string) => {
    setError('');
    setLoading(true);
    try {
      await demoLogin(role);
      toast.success(`Signed in as ${name} (${ROLE_LABELS[role]})`);
      navigate(getHomePathForRole(role));
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Unable to reach authentication server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex bg-canvas text-text-primary">
      {/* LEFT: Organized Company & Role Directory */}
      <div className="hidden lg:flex lg:w-[50%] bg-[#F8F8F7] border-r border-border-default p-[48px] flex-col justify-between select-none">
        <div className="flex items-center gap-[10px]">
          <div className="w-[34px] h-[34px] rounded-[8px] bg-accent-primary flex items-center justify-center text-white font-semibold text-[15px]">
            SP
          </div>
          <div className="flex flex-col">
            <span className="text-[16px] font-semibold text-text-primary tracking-tight">
              SmartProcure
            </span>
            <span className="text-[11px] text-text-tertiary uppercase tracking-wider font-medium">
              Inventory &amp; Supply Chain ERP
            </span>
          </div>
        </div>

        <div className="max-w-[520px] my-auto space-y-[24px]">
          <div className="space-y-[8px]">
            <h1 className="text-[30px] leading-[38px] font-semibold text-text-primary tracking-[-0.02em]">
              Warehouse Inventory &amp; Procurement Portal
            </h1>
            <p className="text-[14px] leading-[22px] text-text-secondary">
              Sign in with your assigned department role to manage stock levels, purchase orders, supplier records, and audit logs.
            </p>
          </div>

          <div className="bg-white border border-border-default rounded-[10px] divide-y divide-border-default shadow-xs">
            <div className="px-[16px] py-[10px] bg-subtle/60 flex items-center justify-between">
              <span className="text-[12px] font-semibold text-text-primary">Department Roles &amp; Permissions</span>
              <span className="text-[11px] text-text-tertiary flex items-center gap-[4px]">
                <Lock size={11} /> Access Controlled
              </span>
            </div>
            {TEAM_ACCOUNTS.map(({ role, name }) => (
              <div key={role} className="px-[16px] py-[10px] flex items-start justify-between gap-[12px]">
                <div className="space-y-[2px]">
                  <div className="flex items-center gap-[8px]">
                    <span className="text-[13px] font-semibold text-text-primary">{name}</span>
                    <Badge variant={ROLE_BADGE_VARIANTS[role]} size="sm">
                      {ROLE_LABELS[role]}
                    </Badge>
                  </div>
                  <p className="text-[12px] text-text-secondary leading-[17px]">
                    {ROLE_DESCRIPTIONS[role]}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="text-[12px] text-text-tertiary">
          SmartProcure Operations • Internal Supply &amp; Inventory System
        </div>
      </div>

      {/* RIGHT: Clean Sign-In Form */}
      <div className="w-full lg:w-[50%] flex items-center justify-center p-[24px] sm:p-[48px] bg-white">
        <div className="w-full max-w-[420px] space-y-[24px]">
          <div className="lg:hidden flex items-center gap-[10px]">
            <div className="w-[32px] h-[32px] rounded-[8px] bg-accent-primary flex items-center justify-center text-white font-semibold text-[14px]">
              SP
            </div>
            <span className="text-[16px] font-semibold text-text-primary">SmartProcure</span>
          </div>

          <div>
            <h2 className="text-[22px] font-semibold text-text-primary tracking-tight">
              {mode === 'login' ? 'Sign in to your account' : 'Register new account'}
            </h2>
            <p className="text-[13px] text-text-secondary mt-[4px]">
              {mode === 'login'
                ? 'Enter your credentials or select a team profile below.'
                : 'New customers can register here to place and track orders.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-[14px]">
            {mode === 'register' && (
              <>
                <Input
                  label="Full Name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your name"
                />
                <div>
                  <label className="text-[12px] font-medium text-text-secondary block mb-[6px]">Account Type</label>
                  <select
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as 'customer' | 'viewer')}
                    className="w-full h-[38px] px-[12px] rounded-[8px] border border-border-default bg-white text-[13px] text-text-primary"
                  >
                    <option value="customer">Customer (Place &amp; Track Orders)</option>
                    <option value="viewer">Viewer (Read-Only Staff)</option>
                  </select>
                </div>
              </>
            )}

            <Input
              label="Work Email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@smartprocure.ai"
            />

            <Input
              label="Password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />

            {error && (
              <div className="p-[10px] rounded-[8px] bg-semantic-danger-bg border border-rose-200 text-[12px] text-semantic-danger font-medium">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </Button>
          </form>

          {mode === 'login' && (
            <div className="pt-[16px] border-t border-border-default space-y-[10px]">
              <div className="text-[12px] font-medium text-text-secondary">
                Switch Team Account
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-[8px]">
                {TEAM_ACCOUNTS.map(({ role, name }) => (
                  <button
                    key={role}
                    type="button"
                    disabled={loading}
                    onClick={() => handleRoleSignIn(role, name)}
                    className="flex items-center justify-between px-[12px] py-[8px] rounded-[8px] border border-border-default bg-subtle/50 hover:bg-subtle hover:border-border-strong text-left transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-text-primary truncate">{name}</div>
                      <div className="text-[11px] text-text-tertiary truncate">{ROLE_LABELS[role]}</div>
                    </div>
                    <ArrowRight size={13} className="text-text-tertiary shrink-0 ml-[6px]" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="text-center text-[13px] text-text-secondary">
            {mode === 'login' ? (
              <>
                Need an account?{' '}
                <button
                  type="button"
                  className="text-accent-primary font-medium hover:underline cursor-pointer"
                  onClick={() => {
                    setMode('register');
                    setError('');
                    setEmail('');
                    setPassword('');
                  }}
                >
                  Register
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  className="text-accent-primary font-medium hover:underline cursor-pointer"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setEmail('admin@smartprocure.ai');
                    setPassword('admin123');
                  }}
                >
                  Back to Sign In
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
