import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, Bell, HelpCircle, LogOut, Settings as SettingsIcon, User, Menu, RefreshCw, Clock } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { Avatar } from '../../design-system/components/Avatar';
import { Badge } from '../../design-system/components/Badge';
import { DropdownMenu } from '../../design-system/components/DropdownMenu';
import { analyticsApi } from '../../services/api';
import { ROLE_BADGE_VARIANTS, ROLE_LABELS } from '../../utils/permissions';
import { formatLiveClock, formatLocalDateTime } from '../../utils/dateTime';
import { Link, useNavigate } from 'react-router-dom';

export interface TopBarProps {
  onOpenCommandPalette: () => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenCommandPalette,
  onToggleSidebar,
}) => {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<
    { id: string; title: string; message: string; type: string; read: boolean; targetUrl?: string; createdAt: string }[]
  >([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const clockTimer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(clockTimer);
  }, []);

  const loadNotifications = () => {
    const customerFilter = user?.role === 'customer' ? (user.full_name || user.email) : undefined;
    analyticsApi
      .notifications(customerFilter)
      .then((data) => setNotifications(data))
      .catch(() => {});
  };

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 15000);
    return () => clearInterval(timer);
  }, [user?.role, user?.full_name, user?.email]);

  const handleNotificationClick = async (evt: { id: string; targetUrl?: string }) => {
    setNotifications((prev) => prev.map((n) => (n.id === evt.id ? { ...n, read: true } : n)));
    setShowNotifications(false);
    try {
      await analyticsApi.markNotificationRead(evt.id);
    } catch {
      // ignore
    }
    navigate(evt.targetUrl || '/inventory');
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleSignOut = () => {
    logout();
    navigate('/login');
  };

  const userSections = [
    {
      title: user?.email || 'Account',
      items: [
        { id: 'profile', label: 'My Profile & Permissions', icon: <User size={15} />, onClick: () => navigate('/settings') },
        { id: 'settings', label: 'Role & Team Settings', icon: <SettingsIcon size={15} />, onClick: () => navigate('/settings') },
        { id: 'switch', label: 'Switch Role / Account', icon: <RefreshCw size={15} />, onClick: handleSignOut },
      ],
    },
    {
      items: [
        { id: 'signout', label: 'Sign Out', icon: <LogOut size={15} />, danger: true, onClick: handleSignOut },
      ],
    },
  ];

  const helpSections = [
    {
      title: 'Resources',
      items: [
        { id: 'docs', label: 'Backend API Docs (/docs)', icon: <HelpCircle size={15} />, onClick: () => window.open('http://127.0.0.1:8000/docs', '_blank') },
        { id: 'shortcuts', label: 'Keyboard Shortcuts (⌘K)', icon: <Search size={15} />, onClick: onOpenCommandPalette },
        { id: 'design-system', label: 'Design System Showcase', icon: <SettingsIcon size={15} />, onClick: () => navigate('/design-system') },
      ],
    },
  ];

  const roleLabel = user ? ROLE_LABELS[user.role] : 'Guest';
  const roleVariant = user ? ROLE_BADGE_VARIANTS[user.role] : 'neutral';

  return (
    <header className="h-[56px] bg-white border-b border-border-default px-[16px] sm:px-[24px] flex items-center justify-between sticky top-0 z-30 select-none">
      <div className="flex items-center gap-[12px]">
        {onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            className="md:hidden text-text-secondary hover:text-text-primary p-[6px] rounded-[6px] hover:bg-subtle"
          >
            <Menu size={20} />
          </button>
        )}
        <Link to="/dashboard" className="flex items-center gap-[10px] group">
          <div className="w-[32px] h-[32px] rounded-[8px] bg-accent-primary flex items-center justify-center text-white shadow-xs font-semibold text-[15px] tracking-tight">
            SP
          </div>
          <div className="flex flex-col">
            <span className="text-[15px] font-semibold text-text-primary tracking-tight leading-none group-hover:text-accent-primary transition-colors">
              SmartProcure
            </span>
            <span className="text-[10px] text-text-tertiary tracking-wider uppercase font-medium mt-[2px]">
              Inventory &amp; Supply ERP
            </span>
          </div>
        </Link>
      </div>

      <div className="flex-1 max-w-[440px] mx-[16px] hidden sm:block">
        <button
          onClick={onOpenCommandPalette}
          className="w-full h-[36px] px-[12px] rounded-[8px] bg-subtle border border-border-default text-text-secondary hover:bg-white hover:border-border-strong text-[13px] flex items-center justify-between shadow-xs transition-all duration-150"
        >
          <div className="flex items-center gap-[8px] text-text-tertiary">
            <Search size={15} />
            <span className="text-text-secondary">Search inventory, POs, suppliers...</span>
          </div>
          <kbd className="text-[11px] font-mono px-[6px] py-[1px] bg-white border border-border-default rounded-[4px] text-text-tertiary shadow-xs">
            ⌘K
          </kbd>
        </button>
      </div>

      <div className="flex items-center gap-[10px]">
        <div className="hidden xl:flex items-center gap-[6px] px-[10px] py-[4px] rounded-[6px] bg-subtle border border-border-default text-[12px] text-text-secondary tabular-nums">
          <Clock size={13} className="text-text-tertiary shrink-0" />
          <span>{formatLiveClock(now)}</span>
        </div>

        <Badge variant={roleVariant} size="sm" dot className="hidden md:inline-flex">
          {roleLabel}
        </Badge>

        <DropdownMenu
          trigger={
            <button className="w-[34px] h-[34px] rounded-[8px] text-text-secondary hover:text-text-primary hover:bg-subtle flex items-center justify-center transition-colors">
              <HelpCircle size={18} />
            </button>
          }
          sections={helpSections}
          align="right"
        />

        <div className="relative">
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="w-[34px] h-[34px] rounded-[8px] text-text-secondary hover:text-text-primary hover:bg-subtle flex items-center justify-center relative transition-colors"
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="absolute top-[6px] right-[6px] w-[7px] h-[7px] bg-semantic-danger rounded-full ring-2 ring-white" />
            )}
          </button>

          <AnimatePresence>
            {showNotifications && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 6 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="absolute right-0 mt-[8px] w-[340px] bg-surface border border-border-default rounded-[12px] shadow-lg py-[8px] z-50 origin-top-right"
              >
                <div className="px-[16px] py-[8px] border-b border-border-default flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-text-primary">Warehouse & Supply Alerts</span>
                  <span className="text-[11px] text-text-tertiary">{notifications.length} recent</span>
                </div>
                <div className="max-h-[300px] overflow-y-auto divide-y divide-border-default">
                  {notifications.length === 0 ? (
                    <div className="p-[16px] text-[12px] text-text-tertiary text-center">No active alerts</div>
                  ) : (
                    notifications.slice(0, 6).map((evt) => (
                      <div
                        key={evt.id}
                        onClick={() => handleNotificationClick(evt)}
                        className={`p-[12px] px-[16px] hover:bg-subtle transition-colors cursor-pointer ${
                          !evt.read ? 'bg-accent-subtle/30' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-[8px]">
                          <p className="text-[13px] font-medium text-text-primary leading-[18px]">{evt.title}</p>
                          {!evt.read && <span className="w-[6px] h-[6px] rounded-full bg-accent-primary shrink-0" />}
                        </div>
                        <p className="text-[12px] text-text-secondary mt-[2px] leading-[16px]">{evt.message}</p>
                        <div className="flex items-center justify-between mt-[4px]">
                          <span className="text-[11px] text-text-tertiary">
                            {formatLocalDateTime(evt.createdAt)}
                          </span>
                          <span className="text-[11px] font-medium text-accent-primary">Open →</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="p-[8px] px-[16px] border-t border-border-default bg-subtle/50 text-center">
                  <Link
                    to="/inventory"
                    onClick={() => setShowNotifications(false)}
                    className="text-[12px] font-medium text-accent-primary hover:underline"
                  >
                    Inspect warehouse stock →
                  </Link>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="h-[20px] w-[1px] bg-border-default mx-[2px]" />

        <DropdownMenu
          trigger={
            <div className="flex items-center gap-[8px] pl-[4px] py-[4px] rounded-[8px] hover:bg-subtle cursor-pointer transition-colors">
              <Avatar name={user?.full_name || 'User'} size="sm" />
              <div className="hidden lg:flex flex-col text-left">
                <span className="text-[13px] font-medium text-text-primary leading-tight">
                  {user?.full_name}
                </span>
                <span className="text-[11px] text-text-tertiary leading-tight">
                  {roleLabel}
                </span>
              </div>
            </div>
          }
          sections={userSections}
          align="right"
        />
      </div>
    </header>
  );
};
