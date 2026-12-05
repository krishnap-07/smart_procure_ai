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
  LineChart,
  Line,
  Legend,
} from 'recharts';
import { analyticsApi } from '../services/api';
import { downloadCSV } from '../utils/exportData';
import toast from 'react-hot-toast';

type ForecastAdvice = 'Buy Now' | 'Hold' | 'Wait' | 'Sell';

interface ForecastRow {
  sku: string;
  name: string;
  category: string;
  unit: string;
  current_price: number;
  predicted_price: number;
  change_pct: number;
  action: ForecastAdvice;
}

const ADVICE_BADGE_VARIANT: Record<ForecastAdvice, 'warning' | 'info' | 'success' | 'danger'> = {
  'Buy Now': 'warning',
  Hold: 'info',
  Wait: 'success',
  Sell: 'danger',
};

const ADVICE_HINT: Record<ForecastAdvice, string> = {
  'Buy Now': 'Price projected to rise — buy before cost increases.',
  Hold: 'Price is stable — hold current stock levels.',
  Wait: 'Price expected to dip — wait for a lower entry.',
  Sell: 'Value projected to drop — sell or trim excess stock.',
};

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
    recommendation: ForecastAdvice;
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
        <Badge variant={ADVICE_BADGE_VARIANT[r.action] || 'neutral'} size="sm">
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
          <div className="p-[10px] px-[14px] rounded-[8px] bg-subtle border border-border-default flex items-center justify-between gap-[10px]">
            <div className="min-w-0">
              <div className="text-[11px] text-text-tertiary">{horizon}-Day Target ({forecastData.name})</div>
              <div className="text-[16px] font-semibold text-text-primary tabular-nums">
                ${forecastData.predicted_price.toLocaleString()} / {forecastData.unit}
              </div>
              <div className="text-[11px] text-text-secondary truncate">
                {ADVICE_HINT[forecastData.recommendation]}
              </div>
            </div>
            <Badge
              variant={ADVICE_BADGE_VARIANT[forecastData.recommendation] || 'neutral'}
              size="md"
            >
              {forecastData.recommendation} ({forecastData.change_pct >= 0 ? '+' : ''}{forecastData.change_pct}%)
            </Badge>
          </div>
        )}
      </div>

      {/* SIMPLE MATERIAL FORECAST CHART */}
      <Card>
        <CardHeader
          title={forecastData ? `${forecastData.name} (${forecastData.sku}) — ${horizon}-Day Price Forecast` : 'Price Forecast'}
          description="Simple trend graph driven by this material's historical unit cost and ML-predicted values"
        />
        <CardBody className="h-[320px]">
          {loading || !forecastData ? (
            <div className="h-full flex items-center justify-center text-text-secondary text-[13px]">
              Generating forecast...
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecastData.series.slice(-12)} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E5E4" />
                <XAxis dataKey="date" stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke="#71717A"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  domain={[(dataMin: number) => Math.floor(dataMin * 0.96), (dataMax: number) => Math.ceil(dataMax * 1.04)]}
                  tickFormatter={(v) => `$${v}`}
                />
                <RechartsTooltip formatter={(value: any) => [`$${Number(value).toLocaleString()}`, undefined]} />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="price"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  name="Actual Price ($)"
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="forecast"
                  stroke="#7C3AED"
                  strokeWidth={3}
                  strokeDasharray="6 4"
                  dot={{ r: 4 }}
                  name="Forecasted Price ($)"
                  connectNulls
                />
              </LineChart>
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
