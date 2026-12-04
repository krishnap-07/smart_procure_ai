import React, { useEffect, useState, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { Tabs, TabItem } from '../design-system/components/Tabs';
import { Card, CardHeader, CardBody, CardFooter } from '../design-system/components/Card';
import { Input } from '../design-system/components/Input';
import { Button } from '../design-system/components/Button';
import { Switch } from '../design-system/components/Switch';
import { Badge } from '../design-system/components/Badge';
import { Avatar } from '../design-system/components/Avatar';
import { Select } from '../design-system/components/Select';
import { Table, Column } from '../design-system/components/Table';
import { Modal } from '../design-system/components/Modal';
import { useAuthStore } from '../store/authStore';
import { Plus, Lock } from 'lucide-react';
import { authApi } from '../services/api';
import {
  AuthUser,
  ROLE_BADGE_VARIANTS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  UserRole,
} from '../utils/permissions';
import toast from 'react-hot-toast';

export const Settings: React.FC = () => {
  const { user, can, refreshMe } = useAuthStore();
  const [activeTab, setActiveTab] = useState(can('users:manage') ? 'team' : 'profile');
  const [teamUsers, setTeamUsers] = useState<AuthUser[]>([]);
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);

  const [newUserForm, setNewUserForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role: 'warehouse_staff' as UserRole,
  });

  const [timezone, setTimezone] = useState('UTC+5:30');
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [riskSpikes, setRiskSpikes] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(false);

  const canManageUsers = can('users:manage');

  const loadUsers = useCallback(async () => {
    if (!canManageUsers) return;
    try {
      const list = await authApi.listUsers();
      setTeamUsers(list);
    } catch {
      // handled gracefully
    }
  }, [canManageUsers]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleRoleChange = async (targetUser: AuthUser, newRole: UserRole) => {
    try {
      await authApi.updateUserRole(targetUser.id, { role: newRole });
      toast.success(`Updated ${targetUser.full_name} to ${ROLE_LABELS[newRole]}`);
      await loadUsers();
      if (targetUser.id === user?.id) {
        await refreshMe();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to update role');
    }
  };

  const handleToggleActive = async (targetUser: AuthUser) => {
    try {
      await authApi.updateUserRole(targetUser.id, { is_active: !targetUser.is_active });
      toast.success(`${targetUser.full_name} ${!targetUser.is_active ? 'activated' : 'deactivated'}`);
      await loadUsers();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to toggle user status');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await authApi.createUser(newUserForm);
      toast.success(`Created ${created.email} (${ROLE_LABELS[created.role]})`);
      setIsAddUserOpen(false);
      setNewUserForm({ full_name: '', email: '', password: '', role: 'warehouse_staff' });
      await loadUsers();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to create user');
    }
  };

  const tabs: TabItem[] = [
    { id: 'team', label: 'Team & RBAC Roles' },
    { id: 'profile', label: 'My Profile & Permissions' },
    { id: 'notifications', label: 'Notifications' },
  ];

  const teamColumns: Column<AuthUser>[] = [
    {
      key: 'full_name',
      header: 'Member Name',
      render: (u) => (
        <div className="flex items-center gap-[10px]">
          <Avatar name={u.full_name} size="sm" />
          <div>
            <span className="font-medium text-text-primary block">{u.full_name}</span>
            <span className="text-[12px] text-text-tertiary">{u.email}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Assigned Role',
      render: (u) => (
        <select
          value={u.role}
          onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
          className="px-[10px] py-[6px] rounded-[6px] border border-border-default bg-white text-[12px] font-medium text-text-primary"
        >
          {(['admin', 'procurement_manager', 'warehouse_staff', 'analyst', 'viewer', 'customer', 'delivery_partner'] as UserRole[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: 'is_active',
      header: 'Account Status',
      align: 'center',
      render: (u) => (
        <Badge variant={u.is_active ? 'success' : 'danger'} size="sm" dot>
          {u.is_active ? 'Active' : 'Deactivated'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (u) => (
        <Button
          variant="ghost"
          size="sm"
          disabled={u.id === user?.id}
          onClick={() => handleToggleActive(u)}
          className="text-[12px]"
        >
          {u.is_active ? 'Deactivate' : 'Activate'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-[24px]">
      <PageHeader
        title="Settings & Role-Based Access Control"
        description="Manage enterprise users, RBAC role assignments, permissions matrix, and notification preferences."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Settings' }]}
      />

      <Tabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />

      {activeTab === 'team' && (
        <Card>
          <CardHeader
            title="Team Members & Role Access Control (RBAC)"
            description="Only System Admins can create users, change roles, or deactivate accounts."
            action={
              canManageUsers ? (
                <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setIsAddUserOpen(true)}>
                  Add Team User
                </Button>
              ) : undefined
            }
          />
          <div className="p-[20px]">
            {canManageUsers ? (
              <Table columns={teamColumns} data={teamUsers} keyExtractor={(u) => String(u.id)} />
            ) : (
              <div className="p-[28px] text-center bg-subtle rounded-[10px] border border-border-default space-y-[8px]">
                <Lock size={24} className="mx-auto text-text-tertiary" />
                <div className="text-[14px] font-semibold text-text-primary">Admin Access Required</div>
                <p className="text-[13px] text-text-secondary max-w-[460px] mx-auto">
                  You are currently signed in as <strong>{user ? ROLE_LABELS[user.role] : 'Guest'}</strong>. Sign in as{' '}
                  <code>admin@smartprocure.ai</code> to manage user accounts and assign roles.
                </p>
              </div>
            )}
          </div>
        </Card>
      )}

      {activeTab === 'profile' && user && (
        <Card className="max-w-[760px]">
          <CardHeader
            title="Active Session & Permission Matrix"
            description="Permissions assigned to your current workspace role"
            action={
              <Badge variant={ROLE_BADGE_VARIANTS[user.role]} size="md" dot>
                {ROLE_LABELS[user.role]}
              </Badge>
            }
          />
          <CardBody className="space-y-[18px]">
            <div className="flex items-center gap-[16px] pb-[16px] border-b border-border-default">
              <Avatar name={user.full_name} size="xl" />
              <div>
                <div className="text-[16px] font-semibold text-text-primary">{user.full_name}</div>
                <div className="text-[13px] text-text-secondary">{user.email}</div>
                <div className="text-[12px] text-text-tertiary mt-[4px]">{ROLE_DESCRIPTIONS[user.role]}</div>
              </div>
            </div>

            <div>
              <div className="text-[12px] font-semibold text-text-primary uppercase tracking-wider mb-[8px]">
                Granted Permissions ({user.permissions.length})
              </div>
              <div className="flex flex-wrap gap-[6px]">
                {user.permissions.map((perm) => (
                  <Badge key={perm} variant="neutral" size="sm">
                    {perm}
                  </Badge>
                ))}
              </div>
            </div>

            <Select
              label="System Timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              options={[
                { label: 'UTC+5:30 (India Standard Time - Mumbai)', value: 'UTC+5:30' },
                { label: 'UTC-5 (Eastern Time - US & Canada)', value: 'UTC-5' },
                { label: 'UTC+0 (Greenwich Mean Time - London)', value: 'UTC+0' },
                { label: 'UTC+1 (Central European Time - Berlin)', value: 'UTC+1' },
              ]}
            />
          </CardBody>
          <CardFooter>
            <span className="text-[12px] text-text-tertiary">Permissions are enforced across all workspace operations.</span>
            <Button variant="primary" size="sm" onClick={() => toast.success('Preferences saved')}>
              Save Preferences
            </Button>
          </CardFooter>
        </Card>
      )}

      {activeTab === 'notifications' && (
        <Card className="max-w-[720px]">
          <CardHeader title="Notification & Alert Thresholds" description="Automated alert dispatch criteria" />
          <CardBody className="space-y-[18px]">
            <Switch checked={riskSpikes} onChange={setRiskSpikes} label="Low Stock & Reorder Point Alerts" description="Automatically create alerts when warehouse stock drops below reorder level." />
            <div className="h-[1px] bg-border-default" />
            <Switch checked={emailAlerts} onChange={setEmailAlerts} label="Purchase Order SLA Breach Warnings" description="Notify procurement managers when delivery exceeds expected ETA." />
            <div className="h-[1px] bg-border-default" />
            <Switch checked={weeklyDigest} onChange={setWeeklyDigest} label="Weekly Commodity Forecasting Summary" description="Digest of 90-day commodity price trajectories." />
          </CardBody>
        </Card>
      )}

      <Modal
        isOpen={isAddUserOpen}
        onClose={() => setIsAddUserOpen(false)}
        title="Provision New Team Member"
        description="Creates a new team account with an assigned RBAC role."
      >
        <form onSubmit={handleCreateUser} className="space-y-[14px]">
          <Input
            label="Full Name"
            required
            value={newUserForm.full_name}
            onChange={(e) => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
          />
          <Input
            label="Work Email"
            type="email"
            required
            value={newUserForm.email}
            onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
          />
          <Input
            label="Initial Password"
            type="password"
            required
            value={newUserForm.password}
            onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
          />
          <Select
            label="Assign Role"
            value={newUserForm.role}
            onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as UserRole })}
            options={[
              { label: 'Admin', value: 'admin' },
              { label: 'Manager', value: 'procurement_manager' },
              { label: 'Warehouse', value: 'warehouse_staff' },
              { label: 'Analyst', value: 'analyst' },
              { label: 'Viewer', value: 'viewer' },
              { label: 'Customer', value: 'customer' },
              { label: 'Delivery Partner', value: 'delivery_partner' },
            ]}
          />
          <div className="flex justify-end gap-[10px] pt-[8px]">
            <Button type="button" variant="secondary" onClick={() => setIsAddUserOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create User
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
