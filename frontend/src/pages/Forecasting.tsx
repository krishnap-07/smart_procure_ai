import React, { useEffect, useState, useCallback } from 'react';
import { PageHeader } from '../design-system/components/PageHeader';
import { Card, CardHeader, CardBody } from '../design-system/components/Card';
import { Button } from '../design-system/components/Button';
import { Badge } from '../design-system/components/Badge';
import { Select } from '../design-system/components/Select';
import { Table, Column } from '../design-system/components/Table';
import { RefreshCw, Download } from 'lucide-react';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Area,
  ComposedChart,
  Line,
} from 'recharts';
import { analyticsApi } from '../services/api';
import { downloadCSV } from '../utils/exportData';
import toast from 'react-hot-toast';

interface ForecastRow {
  sku: string;
  name: string;
  category: string;
  unit: string;
  current_price: number;
  predicted_price: number;
  change_pct: number;
  action: 'Buy Now' | 'Wait' | 'Monitor';
}

export const Forecasting: React.FC = () => {
  const [selectedSku, setSelectedSku] = useState<string>('STL-HR-001');
  const [horizon, setHorizon] = useState<30 | 60 | 90>(90);
  const [summaryRows, setSummaryRows] = useState<ForecastRow[]>([]);
  const [forecastData, setForecastData] = useState<{
    sku: string;
    name: string;
    unit: string;
    current_price: number;
    predicted_price: number;
    change_pct: number;
    recommendation: 'Buy Now' | 'Wait' | 'Monitor';
    series: { date: string; price: number | null; forecast: number | null; lowerBound: number | null; upperBound: number | null }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const rows = await analyticsApi.forecastSummary();
      setSummaryRows(rows);
      if (rows.length && !rows.some((r) => r.sku === selectedSku)) {
        setSelectedSku(rows[0].sku);
      }
    } catch {
      toast.error('Failed to load forecast list');
    }
  }, [selectedSku]);

  const loadForecastChart = useCallback(async (sku: string, periods: number) => {
    setRefreshing(true);
    try {
      const res = await analyticsApi.forecastPrice(sku, periods);
      setForecastData(res);
    } catch {
      toast.error('Failed to generate price forecast');
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadForecastChart(selectedSku, horizon);
  }, [selectedSku, horizon, loadForecastChart]);

  const columns: Column<ForecastRow>[] = [
    {
      key: 'name',
      header: 'Material / SKU',
      render: (r) => (
        <div>
          <span
            className="font-medium text-text-primary hover:text-accent-primary cursor-pointer block"
            onClick={() => setSelectedSku(r.sku)}
          >
            {r.name}
          </span>
          <span className="text-[11px] font-mono text-text-tertiary">{r.sku} • {r.category}</span>
        </div>
      ),
    },
    {
      key: 'current_price',
      header: 'Current Price',
      align: 'right',
      render: (r) => <span className="tabular-nums font-medium">${r.current_price.toLocaleString()} / {r.unit}</span>,
    },
    {
      key: 'predicted_price',
      header: '90D Forecast',
      align: 'right',
      render: (r) => <span className="tabular-nums font-semibold text-accent-primary">${r.predicted_price.toLocaleString()}</span>,
    },
    {
      key: 'change_pct',
      header: 'Change',
      align: 'right',
      render: (r) => (
        <span className={`tabular-nums font-medium ${r.change_pct >= 0 ? 'text-semantic-danger' : 'text-semantic-success'}`}>
          {r.change_pct >= 0 ? '+' : ''}{r.change_pct}%
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Advice',
      align: 'center',
      render: (r) => (
        <Badge variant={r.action === 'Buy Now' ? 'warning' : r.action === 'Wait' ? 'success' : 'neutral'} size="sm">
          {r.action}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-[20px]">
      <PageHeader
        title="Material Price Forecasting"
        description="Fast Ridge Seasonal ML time-series price projections anchored to your warehouse unit costs."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Forecasting' }]}
        actions={
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button
              variant="secondary"
              size="sm"
              icon={<Download size={14} />}
              onClick={() => {
                downloadCSV('smartprocure_price_forecasts.csv', summaryRows);
                toast.success('Forecast CSV downloaded');
              }}
            >
              Export CSV
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />}
              onClick={() => loadForecastChart(selectedSku, horizon)}
            >
              Refresh Forecast
            </Button>
          </div>
        }
      />

      {/* CONTROLS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-[14px] bg-white p-[16px] rounded-[10px] border border-border-default items-end">
        <Select
          label="Select Material"
          value={selectedSku}
          onChange={(e) => setSelectedSku(e.target.value)}
          options={summaryRows.map((r) => ({ label: `${r.name} (${r.sku})`, value: r.sku }))}
        />

        <div>
          <label className="text-[12px] font-medium text-text-secondary block mb-[6px]">Forecast Window</label>
          <div className="flex gap-[6px]">
            {([30, 60, 90] as const).map((days) => (
              <Button
                key={days}
                type="button"
                variant={horizon === days ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setHorizon(days)}
              >
                {days} Days
              </Button>
            ))}
          </div>
        </div>

        {forecastData && (
          <div className="p-[10px] px-[14px] rounded-[8px] bg-subtle border border-border-default flex items-center justify-between">
            <div>
              <div className="text-[11px] text-text-tertiary">{horizon}-Day Target ({forecastData.name})</div>
              <div className="text-[16px] font-semibold text-text-primary tabular-nums">
                ${forecastData.predicted_price.toLocaleString()} / {forecastData.unit}
              </div>
            </div>
            <Badge
              variant={forecastData.recommendation === 'Buy Now' ? 'warning' : forecastData.recommendation === 'Wait' ? 'success' : 'neutral'}
              size="md"
            >
              {forecastData.recommendation} ({forecastData.change_pct >= 0 ? '+' : ''}{forecastData.change_pct}%)
            </Badge>
          </div>
        )}
      </div>

      {/* FORECAST CHART */}
      <Card>
        <CardHeader
          title={forecastData ? `${forecastData.name} (${forecastData.sku}) — Historical & ${horizon}-Day Forecast` : 'Price Forecast'}
          description="Solid line = historical price • Dashed line = predicted price • Shaded band = confidence range"
        />
        <CardBody className="h-[340px]">
          {loading || !forecastData ? (
            <div className="h-full flex items-center justify-center text-text-secondary text-[13px]">
              Generating forecast...
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={forecastData.series} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E5E4" />
                <XAxis dataKey="date" stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} domain={['auto', 'auto']} tickFormatter={(v) => `$${v}`} />
                <RechartsTooltip />
                <Area type="monotone" dataKey="upperBound" stroke="none" fill="#7C3AED" fillOpacity={0.12} name="Upper Bound" />
                <Area type="monotone" dataKey="lowerBound" stroke="none" fill="#FFFFFF" fillOpacity={1} name="Lower Bound" />
                <Line type="monotone" dataKey="price" stroke="#4F46E5" strokeWidth={2.5} dot={false} name="Historical Price ($)" connectNulls />
                <Line type="monotone" dataKey="forecast" stroke="#7C3AED" strokeWidth={2.5} strokeDasharray="5 5" dot={{ r: 3 }} name="Predicted Price ($)" connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </CardBody>
      </Card>

      {/* SUMMARY TABLE */}
      <Card>
        <CardHeader title="All Materials Forecast Summary" description="Click any material row to inspect its forecast chart" />
        <div className="p-[16px]">
          <Table
            columns={columns}
            data={summaryRows}
            keyExtractor={(r) => r.sku}
            onRowClick={(r) => setSelectedSku(r.sku)}
          />
        </div>
      </Card>
    </div>
  );
};
