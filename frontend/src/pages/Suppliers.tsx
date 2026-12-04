import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { DataTable } from '../design-system/components/DataTable';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { Avatar } from '../design-system/components/Avatar';
import { Select } from '../design-system/components/Select';
import { Modal } from '../design-system/components/Modal';
import { Input } from '../design-system/components/Input';
import { Plus, LayoutGrid, List, Eye } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Column } from '../design-system/components/Table';
import { StaggerContainer, StaggerItem } from '../design-system/motion/StaggerContainer';
import { BackendSupplier, suppliersApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import toast from 'react-hot-toast';

export const Suppliers: React.FC = () => {
  const navigate = useNavigate();
  const { can } = useAuthStore();
  const [suppliers, setSuppliers] = useState<BackendSupplier[]>([]);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  const canWriteSuppliers = can('suppliers:write');

  const [newSupplier, setNewSupplier] = useState({
    name: '',
    country: 'USA',
    city: 'Chicago',
    industry: 'Steel & Metals',
    commodity: 'Industrial Grade Alloys',
    tier: 'Silver',
    contact_person: '',
    contact_email: '',
    lead_time_days: 14,
  });

  const loadSuppliers = useCallback(async () => {
    try {
      const list = await suppliersApi.list();
      setSuppliers(list);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const countries = useMemo(() => {
    const list = Array.from(new Set(suppliers.map((s) => s.country)));
    return [{ label: 'All Countries', value: 'ALL' }, ...list.map((c) => ({ label: c, value: c }))];
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    return suppliers.filter((s) => {
      if (countryFilter !== 'ALL' && s.country !== countryFilter) return false;
      if (riskFilter !== 'ALL' && s.risk_tier !== riskFilter) return false;
      if (tierFilter !== 'ALL' && s.tier !== tierFilter) return false;
      return true;
    });
  }, [suppliers, countryFilter, riskFilter, tierFilter]);

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupplier.name.trim()) return;
    try {
      const created = await suppliersApi.create({
        name: newSupplier.name,
        country: newSupplier.country,
        city: newSupplier.city,
        industry: newSupplier.industry,
        commodity: newSupplier.commodity,
        tier: newSupplier.tier,
        contact_person: newSupplier.contact_person || 'Procurement Rep',
        contact_email: newSupplier.contact_email || 'sales@supplier.com',
        lead_time_days: Number(newSupplier.lead_time_days),
      });
      toast.success(`Onboarded supplier ${created.name}`);
      setIsAddModalOpen(false);
      setNewSupplier({
        name: '',
        country: 'USA',
        city: 'Chicago',
        industry: 'Steel & Metals',
        commodity: 'Industrial Grade Alloys',
        tier: 'Silver',
        contact_person: '',
        contact_email: '',
        lead_time_days: 14,
      });
      await loadSuppliers();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not create supplier');
    }
  };

  const columns: Column<BackendSupplier>[] = [
    {
      key: 'name',
      header: 'Supplier Organization',
      sortable: true,
      render: (s) => (
        <div className="flex items-center gap-[10px]">
          <Avatar name={s.name} size="sm" />
          <div className="truncate">
            <span
              className="font-medium text-text-primary hover:text-accent-primary cursor-pointer truncate block"
              onClick={() => navigate(`/suppliers/${s.id}`)}
            >
              {s.name}
            </span>
            <span className="text-[12px] text-text-tertiary">{s.commodity}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'country',
      header: 'Country',
      sortable: true,
      render: (s) => <span className="text-text-secondary text-[13px]">{s.country}</span>,
    },
    {
      key: 'industry',
      header: 'Industry',
      sortable: true,
      render: (s) => <span className="text-text-secondary">{s.industry}</span>,
    },
    {
      key: 'tier',
      header: 'Tier',
      align: 'center',
      sortable: true,
      render: (s) => (
        <Badge variant={s.tier === 'Platinum' ? 'info' : s.tier === 'Gold' ? 'warning' : 'neutral'} size="sm">
          {s.tier}
        </Badge>
      ),
    },
    {
      key: 'overall_score',
      header: 'Performance',
      align: 'right',
      sortable: true,
      render: (s) => <span className="tabular-nums font-medium">{s.overall_score}%</span>,
    },
    {
      key: 'risk_tier',
      header: 'Risk Tier',
      align: 'center',
      sortable: true,
      render: (s) => {
        const v: Record<string, 'success' | 'warning' | 'danger'> = {
          Low: 'success',
          Medium: 'warning',
          High: 'danger',
        };
        return <Badge variant={v[s.risk_tier] || 'neutral'} size="sm" dot>{s.risk_tier}</Badge>;
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (s) => (
        <Button variant="ghost" size="sm" icon={<Eye size={13} />} onClick={() => navigate(`/suppliers/${s.id}`)}>
          Profile
        </Button>
      ),
    },
  ];

  return (
    <StaggerContainer className="space-y-[20px]">
      <StaggerItem>
        <PageHeader
          title="Suppliers Directory"
          description="Approved vendor registry with SLA performance metrics and geopolitical risk scores."
          breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Suppliers' }]}
          actions={
            <>
              <div className="flex items-center bg-subtle border border-border-default rounded-[8px] p-[2px]">
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-[6px] rounded-[6px] cursor-pointer ${viewMode === 'table' ? 'bg-white shadow-xs' : 'text-text-secondary'}`}
                >
                  <List size={15} />
                </button>
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-[6px] rounded-[6px] cursor-pointer ${viewMode === 'grid' ? 'bg-white shadow-xs' : 'text-text-secondary'}`}
                >
                  <LayoutGrid size={15} />
                </button>
              </div>
              {canWriteSuppliers && (
                <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setIsAddModalOpen(true)}>
                  Add Supplier
                </Button>
              )}
            </>
          }
        />
      </StaggerItem>

      <StaggerItem>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-[12px] bg-white p-[14px] rounded-[10px] border border-border-default">
          <Select label="Filter by Country" value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} options={countries} />
          <Select
            label="Filter by Risk Tier"
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            options={[
              { label: 'All Risk Levels', value: 'ALL' },
              { label: 'Low Risk', value: 'Low' },
              { label: 'Medium Risk', value: 'Medium' },
              { label: 'High Risk', value: 'High' },
            ]}
          />
          <Select
            label="Filter by Tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            options={[
              { label: 'All Tiers', value: 'ALL' },
              { label: 'Platinum', value: 'Platinum' },
              { label: 'Gold', value: 'Gold' },
              { label: 'Silver', value: 'Silver' },
              { label: 'Bronze', value: 'Bronze' },
            ]}
          />
        </div>
      </StaggerItem>

      <StaggerItem>
        {loading ? (
          <div className="p-[40px] text-center text-text-secondary bg-white border border-border-default rounded-[12px]">
            Loading suppliers...
          </div>
        ) : viewMode === 'table' ? (
          <DataTable
            columns={columns}
            data={filteredSuppliers}
            keyExtractor={(s) => String(s.id)}
            searchableKey="name"
            searchPlaceholder="Search supplier by name..."
            onRowClick={(s) => navigate(`/suppliers/${s.id}`)}
            pageSize={10}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[16px]">
            {filteredSuppliers.map((s) => (
              <div
                key={s.id}
                onClick={() => navigate(`/suppliers/${s.id}`)}
                className="bg-white border border-border-default rounded-[12px] p-[18px] hover:border-accent-primary cursor-pointer transition-colors space-y-[12px]"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-[10px]">
                    <Avatar name={s.name} size="sm" />
                    <div>
                      <h4 className="font-semibold text-text-primary text-[14px]">{s.name}</h4>
                      <span className="text-[12px] text-text-tertiary">{s.country} • {s.industry}</span>
                    </div>
                  </div>
                  <Badge variant={s.risk_tier === 'High' ? 'danger' : s.risk_tier === 'Medium' ? 'warning' : 'success'} size="sm" dot>
                    {s.risk_tier}
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-[8px] pt-[8px] border-t border-border-default text-[12px]">
                  <div>
                    <span className="text-text-tertiary block">Quality</span>
                    <span className="font-semibold tabular-nums">{s.quality_score}%</span>
                  </div>
                  <div>
                    <span className="text-text-tertiary block">Delivery</span>
                    <span className="font-semibold tabular-nums">{s.delivery_score}%</span>
                  </div>
                  <div>
                    <span className="text-text-tertiary block">Lead Time</span>
                    <span className="font-semibold tabular-nums">{s.lead_time_days}d</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </StaggerItem>

      <Modal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Onboard New Supplier"
        description="Adds a new vendor organization to the approved supplier registry."
      >
        <form onSubmit={handleAddSupplier} className="space-y-[14px]">
          <Input
            label="Organization Name"
            required
            value={newSupplier.name}
            onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
            placeholder="e.g. ArcelorMittal Global"
          />
          <div className="grid grid-cols-2 gap-[12px]">
            <Input
              label="Country"
              required
              value={newSupplier.country}
              onChange={(e) => setNewSupplier({ ...newSupplier, country: e.target.value })}
            />
            <Input
              label="City"
              value={newSupplier.city}
              onChange={(e) => setNewSupplier({ ...newSupplier, city: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-[12px]">
            <Input
              label="Industry"
              required
              value={newSupplier.industry}
              onChange={(e) => setNewSupplier({ ...newSupplier, industry: e.target.value })}
            />
            <Input
              label="Primary Commodity"
              required
              value={newSupplier.commodity}
              onChange={(e) => setNewSupplier({ ...newSupplier, commodity: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-[12px]">
            <Select
              label="Supplier Tier"
              value={newSupplier.tier}
              onChange={(e) => setNewSupplier({ ...newSupplier, tier: e.target.value })}
              options={[
                { label: 'Platinum', value: 'Platinum' },
                { label: 'Gold', value: 'Gold' },
                { label: 'Silver', value: 'Silver' },
                { label: 'Bronze', value: 'Bronze' },
              ]}
            />
            <Input
              label="Lead Time (Days)"
              type="number"
              value={newSupplier.lead_time_days}
              onChange={(e) => setNewSupplier({ ...newSupplier, lead_time_days: Number(e.target.value) })}
            />
          </div>
          <div className="grid grid-cols-2 gap-[12px]">
            <Input
              label="Contact Person"
              value={newSupplier.contact_person}
              onChange={(e) => setNewSupplier({ ...newSupplier, contact_person: e.target.value })}
            />
            <Input
              label="Contact Email"
              type="email"
              value={newSupplier.contact_email}
              onChange={(e) => setNewSupplier({ ...newSupplier, contact_email: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-[10px] pt-[8px]">
            <Button type="button" variant="secondary" onClick={() => setIsAddModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Onboard Supplier
            </Button>
          </div>
        </form>
      </Modal>
    </StaggerContainer>
  );
};
