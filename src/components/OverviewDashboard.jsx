import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Activity,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  Database,
  FileCheck2,
  Fuel,
  Leaf,
  LockKeyhole,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Thermometer,
  Wheat,
  Wind
} from 'lucide-react';
import { COMMODITIES_METADATA, HISTORICAL_SERIES } from '../data/commoditiesData';
import { sha256Sync } from '../utils/cryptoSimulator';
import { parseCsv } from '../utils/csvParser';

const COMMODITY_CODES = {
  onions_red: 'red_onions',
  rice_regular: 'regular_milled_rice',
  tomatoes: 'tomatoes'
};

const COMMODITY_LABELS = {
  onions_red: 'Red onions',
  rice_regular: 'Regular milled rice',
  tomatoes: 'Tomatoes'
};

const RANGE_MONTHS = [
  { label: '1M', months: 1 },
  { label: '3M', months: 3 },
  { label: '6M', months: 6 },
  { label: '1Y', months: 12 }
];

const formatDate = (date, options = { month: 'short', day: 'numeric', year: '2-digit' }) =>
  new Intl.DateTimeFormat('en-PH', options).format(new Date(`${date}T00:00:00`));

function pearsonCorrelation(first, second) {
  const pairs = first.map((value, index) => [value, second[index]])
    .filter(([left, right]) => Number.isFinite(left) && Number.isFinite(right));
  if (pairs.length < 3) return null;
  const leftMean = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length;
  const rightMean = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length;
  const numerator = pairs.reduce((sum, pair) => sum + (pair[0] - leftMean) * (pair[1] - rightMean), 0);
  const leftVariance = pairs.reduce((sum, pair) => sum + (pair[0] - leftMean) ** 2, 0);
  const rightVariance = pairs.reduce((sum, pair) => sum + (pair[1] - rightMean) ** 2, 0);
  if (!leftVariance || !rightVariance) return null;
  return numerator / Math.sqrt(leftVariance * rightVariance);
}

function useProjectOutputs() {
  const [outputs, setOutputs] = useState({ forecasts: [], metrics: [], hashes: {}, verificationDate: '', error: '' });

  useEffect(() => {
    let active = true;
    const filenames = ['pampanga_forecasts.csv', 'model_accuracy_metrics.csv', 'model_diagnostics.csv', 'price_spike_sensitivity.csv'];
    Promise.all(filenames.map(async (filename) => {
      const response = await fetch(`/data/${filename}`);
      if (!response.ok) throw new Error(`${filename} could not be loaded.`);
      return [filename, await response.text()];
    })).then((files) => {
      if (!active) return;
      const fileContents = Object.fromEntries(files);
      setOutputs({
        forecasts: parseCsv(fileContents['pampanga_forecasts.csv']).records,
        metrics: parseCsv(fileContents['model_accuracy_metrics.csv']).records,
        hashes: Object.fromEntries(files.map(([filename, contents]) => [filename, sha256Sync(contents)])),
        verificationDate: new Date().toISOString(),
        error: ''
      });
    }).catch((error) => {
      if (active) setOutputs((current) => ({
        ...current,
        error: error instanceof Error ? error.message : String(error)
      }));
    });
    return () => { active = false; };
  }, []);

  return outputs;
}

function MiniTrend({ series, color }) {
  const data = series.map((item) => ({ value: item.price }));
  return (
    <div className="mini-trend" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function AlertTrend({ series }) {
  const data = series.map((item) => ({ value: item.price }));
  return (
    <div className="alert-trend" aria-label="Price history trend">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <Line type="monotone" dataKey="value" stroke="#bd715b" strokeWidth={1.7} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function MetricTile({ label, value, note }) {
  return (
    <div className="metric-tile">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

function SectionHeading({ eyebrow, title, action }) {
  return (
    <div className="section-heading">
      <div>
        <span className="section-eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      {action}
    </div>
  );
}

function OverviewDashboard({ onNavigate, batches, selectedCommodityId, onSelectCommodity, onOpenUsageHistory, focusSection, defenseTourStep }) {
  const { forecasts, metrics, hashes, verificationDate, error } = useProjectOutputs();
  const [range, setRange] = useState(6);
  const [selectedModel, setSelectedModel] = useState('Naive');
  const [analyticsTab, setAnalyticsTab] = useState('Correlation');
  const [alertThreshold, setAlertThreshold] = useState(15);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  useEffect(() => {
    if (focusSection) document.getElementById(focusSection)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusSection]);

  const commodities = ['rice_regular', 'onions_red', 'tomatoes'].map((id) => {
    const history = HISTORICAL_SERIES[id] || [];
    const latest = history.at(-1);
    const metadata = COMMODITIES_METADATA.find((item) => item.id === id);
    const previous = history.at(-2);
    const change = latest && previous ? ((latest.price - previous.price) / previous.price) * 100 : null;
    return { id, history, latest, metadata, change };
  });

  const selectedHistory = HISTORICAL_SERIES[selectedCommodityId] || HISTORICAL_SERIES.onions_red;
  const latestHistoryDate = selectedHistory.at(-1)?.date;
  const forecastRows = forecasts
    .filter((row) => row.commodity === (COMMODITY_CODES[selectedCommodityId] || COMMODITY_CODES.onions_red))
    .filter((row) => row.model === selectedModel && row.split === 'Final Review' && row.is_observed === 'FALSE')
    .filter((row) => row.week_start && (!latestHistoryDate || row.week_start > latestHistoryDate))
    .map((row) => ({
      date: row.week_start,
      forecast: Number(row.predicted_php_kg),
      bandBase: Number(row.predicted_php_kg) * 0.9,
      bandWidth: Number(row.predicted_php_kg) * 0.2
    }))
    .filter((row) => Number.isFinite(row.forecast))
    .slice(0, 12);

  const cutoffDate = latestHistoryDate
    ? new Date(`${latestHistoryDate}T00:00:00`).setMonth(new Date(`${latestHistoryDate}T00:00:00`).getMonth() - range)
    : 0;
  const actualRows = selectedHistory
    .filter((row) => new Date(`${row.date}T00:00:00`).getTime() >= cutoffDate)
    .map((row) => ({ date: row.date, actual: row.price }));
  const chartRows = [...actualRows, ...forecastRows].sort((first, second) => first.date.localeCompare(second.date));

  const commodityMetric = metrics.filter((row) =>
    row.commodity === COMMODITY_CODES[selectedCommodityId] &&
    row.model === selectedModel &&
    row.split === 'Final Review'
  );
  const selectedMetric = commodityMetric[0];
  const modelComparison = [...new Set(metrics
    .filter((row) => row.commodity === COMMODITY_CODES[selectedCommodityId] && row.split === 'Final Review')
    .map((row) => row.model))]
    .map((model) => {
      const row = metrics.find((item) => item.commodity === COMMODITY_CODES[selectedCommodityId] && item.model === model && item.split === 'Final Review');
      return row ? { model: model.replace(' (Univariate)', ''), mae: Number(row.MAE) } : null;
    })
    .filter((row) => row && Number.isFinite(row.mae))
    .sort((first, second) => first.mae - second.mae)
    .slice(0, 6);

  const correlationRows = useMemo(() => {
    return ['rice_regular', 'onions_red', 'tomatoes'].map((id) => {
      const history = HISTORICAL_SERIES[id] || [];
      return {
        id,
        rainfallProxy: pearsonCorrelation(history.map((row) => row.price), history.map((row) => row.rainfallLag14))
      };
    });
  }, []);

  const alerts = commodities.map(({ id, history }) => {
    const latest = history.at(-1);
    const preceding = history.slice(-5, -1);
    if (!latest || preceding.length === 0) return null;
    const average = preceding.reduce((sum, row) => sum + row.price, 0) / preceding.length;
    const difference = ((latest.price - average) / average) * 100;
    return { id, latest, average, difference, preceding };
  }).filter((alert) => alert && Math.abs(alert.difference) >= alertThreshold);

  const verifiedBatchCount = batches.filter((batch) => batch.status !== 'flagged').length;
  const totalBatchCount = batches.length;

  return (
    <div className="overview-page">
      <div className="page-intro">
        <div>
          <div className="breadcrumb"><span>Workspace</span><span>/</span><strong>Dashboard</strong></div>
          <h1>Market overview</h1>
          <p>Regional prices, model outputs, and provenance signals in one view.</p>
        </div>
        <div className="intro-meta">
          <span className="date-stamp"><Clock3 size={15} />Series through {formatDate(selectedHistory.at(-1)?.date)}</span>
          <button className="quiet-button" onClick={onOpenUsageHistory} aria-label="Open recent activity" title="Recent activity"><Activity size={17} /></button>
        </div>
      </div>

      <div className="overview-callout">
        <div className="callout-mark"><Leaf size={19} /></div>
        <div>
          <strong>Research workspace</strong>
          <span>Historical project data through May 30, 2026. Figures shown are not a live market feed.</span>
        </div>
        <button className="text-action" onClick={() => onNavigate('forecasting')}>Open forecasting <ArrowRight size={15} /></button>
      </div>

      <section className="price-grid" aria-label="Latest commodity prices and verification status">
        {commodities.map(({ id, history, latest, change, metadata }, index) => {
          const colors = ['#36785d', '#b27a2b', '#4b7f9b'];
          const TrendIcon = change >= 0 ? ArrowUpRight : ArrowDownRight;
          return (
            <button
              key={id}
              className={`price-card ${selectedCommodityId === id ? 'price-card-selected' : ''}`}
              onClick={() => onSelectCommodity(id)}
              aria-pressed={selectedCommodityId === id}
            >
              <span className="price-card-label">{metadata?.name}</span>
              <span className="price-card-value">{latest ? `PHP ${latest.price.toFixed(2)}` : 'Unavailable'}</span>
              <span className="price-card-foot">
                <span>PHP/kg <span className="price-date">{latest ? `${formatDate(latest.date)} · vs previous observation` : ''}</span></span>
                {change !== null && <span className={`change-pill ${change >= 0 ? 'change-up' : 'change-down'}`}><TrendIcon size={13} />{change > 0 ? '+' : ''}{change.toFixed(1)}%</span>}
              </span>
              <MiniTrend series={history.slice(-9)} color={colors[index]} />
            </button>
          );
        })}
        <button className="verification-card" onClick={() => onNavigate('audit')}>
          <div className="verification-heading"><span className="verification-icon"><ShieldCheck size={18} /></span><span>Data verification</span><ArrowRight size={15} /></div>
          <div className="verification-line"><span>SHA-256 integrity</span><strong><Check size={13} /> Simulator available</strong></div>
          <div className="verification-line"><span>ECDSA P-256</span><strong className="verification-limited"><CircleAlert size={13} /> Demo only</strong></div>
          <span className="verification-foot">{verifiedBatchCount}/{totalBatchCount} seeded demo batches unflagged</span>
        </button>
      </section>

      <div className="content-grid forecast-grid">
        <section className={`panel forecast-panel ${defenseTourStep === 1 ? 'ring-2 ring-emerald-600 ring-offset-2 ring-offset-white' : ''}`} id="forecast-overview">
          <SectionHeading
            eyebrow="PRICE MONITORING"
            title="Price forecast overview"
            action={(
              <div className="forecast-controls">
                <label className="select-wrap">
                  <span className="sr-only">Select commodity</span>
                  <select value={selectedCommodityId} onChange={(event) => onSelectCommodity(event.target.value)}>
                    {['rice_regular', 'onions_red', 'tomatoes'].map((id) => <option key={id} value={id}>{COMMODITY_LABELS[id]}</option>)}
                  </select>
                  <ChevronDown size={14} />
                </label>
                <div className="segmented-control" aria-label="Forecast history range">
                  {RANGE_MONTHS.map((item) => <button key={item.label} className={range === item.months ? 'segment-active' : ''} onClick={() => setRange(item.months)}>{item.label}</button>)}
                </div>
              </div>
            )}
          />
          <div className="chart-legend">
            <span><i className="legend-dot legend-actual" />Historical actual</span>
            <span><i className="legend-dot legend-forecast" />R forecast, provisional</span>
            <span><i className="legend-band" />Illustrative ±10% band</span>
          </div>
          <div className="main-chart">
            {chartRows.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartRows} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <defs><linearGradient id="confidenceFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent-green)" stopOpacity={0.2} /><stop offset="100%" stopColor="var(--accent-green)" stopOpacity={0.04} /></linearGradient></defs>
                  <CartesianGrid stroke="var(--border-color)" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(value) => formatDate(value, { month: 'short', year: '2-digit' })} tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tickFormatter={(value) => `₱${value}`} tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
                  <Tooltip labelFormatter={(value) => formatDate(value)} formatter={(value, name) => [value == null ? '—' : `PHP ${Number(value).toFixed(2)}/kg`, name]} contentStyle={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 8, color: 'var(--text-primary)', fontSize: 12, boxShadow: '0 8px 24px #1c3d2412' }} />
                  <ReferenceLine y={0} stroke="var(--border-strong)" />
                  <Area dataKey="bandBase" stackId="confidence" stroke="none" fill="transparent" connectNulls />
                  <Area dataKey="bandWidth" stackId="confidence" stroke="none" fill="url(#confidenceFill)" connectNulls />
                  <Line type="monotone" dataKey="actual" name="Historical actual" stroke="#36785d" strokeWidth={2.5} dot={{ r: 2, fill: '#36785d', strokeWidth: 0 }} connectNulls />
                  <Line type="monotone" dataKey="forecast" name="R forecast (provisional)" stroke="#bd8240" strokeWidth={2.5} strokeDasharray="6 5" dot={{ r: 2.5, fill: '#bd8240', strokeWidth: 0 }} connectNulls />
                </AreaChart>
              </ResponsiveContainer>
            ) : <div className="chart-empty">No dated price observations are available for this selection.</div>}
          </div>
          <div className="chart-note"><CircleAlert size={14} /><span>Forecast bands are an illustrative ±10% display, not a model-derived confidence interval. R forecasts are shown only when the bundled output contains later predicted rows.</span></div>
          {!forecastRows.length && <div className="inline-note">No later forecast rows are available for {COMMODITY_LABELS[selectedCommodityId]} in the selected model; only observed project history is plotted.</div>}
          {error && <div role="status" className="inline-note">Model CSV status: {error}</div>}
        </section>

        <section className="panel performance-panel" id="model-performance">
          <SectionHeading eyebrow="MODEL EVALUATION" title="Performance" action={<span className="status-tag status-provisional">Provisional</span>} />
          <label className="field-label" htmlFor="model-select">Model</label>
          <div className="select-wrap model-select-wrap">
            <select id="model-select" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)}>
              {[...new Set(metrics.filter((row) => row.split === 'Final Review').map((row) => row.model))].sort().map((model) => <option key={model} value={model}>{model}</option>)}
            </select>
            <ChevronDown size={14} />
          </div>
          <div className="metric-grid">
            <MetricTile label="MAE" value={selectedMetric ? Number(selectedMetric.MAE).toFixed(2) : '—'} note="PHP/kg" />
            <MetricTile label="RMSE" value={selectedMetric ? Number(selectedMetric.RMSE).toFixed(2) : '—'} note="PHP/kg" />
            <MetricTile label="MAPE" value={selectedMetric ? `${Number(selectedMetric.MAPE).toFixed(1)}%` : '—'} note="Percent" />
            <MetricTile label="MASE" value={selectedMetric ? Number(selectedMetric.MASE).toFixed(2) : '—'} note="Scaled error" />
          </div>
          <div className="comparison-title"><span>Final review MAE by model</span><span>Lower is better</span></div>
          <div className="comparison-chart">
            {modelComparison.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={modelComparison} layout="vertical" margin={{ top: 2, right: 20, left: 8, bottom: 2 }}>
                  <CartesianGrid stroke="var(--border-color)" horizontal={false} />
                  <XAxis type="number" tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="model" width={108} tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(value) => [`${Number(value).toFixed(2)} PHP/kg`, 'MAE']} contentStyle={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 8, color: 'var(--text-primary)', fontSize: 11 }} />
                  <Bar dataKey="mae" name="MAE" fill="#527d66" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <div className="chart-empty">Waiting for bundled model metrics…</div>}
          </div>
          <p className="caveat-copy">The bundled evaluation marks these scores as provisional: prices were interpolated from monthly observations and fuel/weather predictors are proxies, not validated observed series.</p>
        </section>
      </div>

      <div className="content-grid analysis-grid">
        <section className="panel analytics-panel" id="correlation-section">
          <SectionHeading eyebrow="EXOGENOUS VARIABLES" title="Gas, weather & commodity correlation" action={<span className="data-count">{selectedHistory.length} dated records</span>} />
          <div className="tab-row" role="tablist" aria-label="Analytics views">
            {['Correlation', 'Trends', 'Insights'].map((tab) => <button role="tab" aria-selected={analyticsTab === tab} className={analyticsTab === tab ? 'tab-active' : ''} key={tab} onClick={() => setAnalyticsTab(tab)}>{tab}</button>)}
          </div>
          {analyticsTab === 'Correlation' && (
            <div className="correlation-heatmap" role="table" aria-label="Commodity price correlations">
              <div className="heatmap-row heatmap-head" role="row">
                <span role="columnheader">Commodity</span><span role="columnheader">Fuel</span><span role="columnheader">Rainfall*</span><span role="columnheader">Temperature</span>
              </div>
              {correlationRows.map(({ id, rainfallProxy }) => (
                <div className="heatmap-row" role="row" key={id}>
                  <strong role="rowheader">{COMMODITY_LABELS[id]}</strong>
                  <span role="cell" className="heatmap-cell heatmap-na" title="No date-verified fuel observations">N/A</span>
                  <span role="cell" className="heatmap-cell" style={{ backgroundColor: `color-mix(in srgb, var(--accent-green) ${Math.round((0.1 + Math.abs(rainfallProxy || 0) * 0.3) * 100)}%, var(--bg-surface-elevated))` }} title="Calculated against the climatological-normal proxy, not observed rainfall">{rainfallProxy == null ? 'N/A' : rainfallProxy.toFixed(2)}</span>
                  <span role="cell" className="heatmap-cell heatmap-na" title="No aligned temperature observations">N/A</span>
                </div>
              ))}
              <p className="heatmap-note">Pearson r. Fuel is omitted because report dates are unverified; rainfall is a climatological-normal proxy, not a measured weather relationship. Temperature is unavailable.</p>
            </div>
          )}
          {analyticsTab === 'Trends' && (
            <div className="trend-summary">
              <div className="trend-summary-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={selectedHistory}><CartesianGrid stroke="var(--border-color)" vertical={false} /><XAxis dataKey="date" tickFormatter={(value) => formatDate(value, { month: 'short' })} tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={18} /><YAxis tickFormatter={(value) => `₱${value}`} tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} axisLine={false} tickLine={false} width={42} /><Tooltip labelFormatter={(value) => formatDate(value)} formatter={(value) => [`PHP ${Number(value).toFixed(2)}/kg`, 'Observed series']} contentStyle={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 8, color: 'var(--text-primary)', fontSize: 11 }} /><Line dataKey="price" stroke="#36785d" strokeWidth={2.5} dot={false} /></LineChart></ResponsiveContainer></div>
              <p>Historical series for {COMMODITY_LABELS[selectedCommodityId]}. Values retain source observation dates; the display does not interpolate missing records.</p>
            </div>
          )}
          {analyticsTab === 'Insights' && (
            <div className="insight-copy"><Sparkles size={18} /><p>Correlation values are descriptive calculations over the aligned project series only. Rainfall columns are linked to climatological normals; temperature observations and date-verified fuel reports are not available here, so no statistical finding is reported for them.</p></div>
          )}
          <div className="analytics-footnote"><Database size={14} /> Pearson r calculated in-browser; association does not establish causation.</div>
        </section>

        <section className="panel alerts-panel" id="price-alerts">
          <SectionHeading eyebrow="THRESHOLD MONITOR" title="Price spike alerts" action={<span className="status-tag">Historical check</span>} />
          <div className="threshold-control">
            <label htmlFor="alert-threshold">Alert threshold</label>
            <strong>{alertThreshold}%</strong>
            <input id="alert-threshold" type="range" min="5" max="50" step="1" value={alertThreshold} onChange={(event) => setAlertThreshold(Number(event.target.value))} />
          </div>
          <p className="alert-window-note">Latest observation compared with the mean of up to four preceding records. These are historical detections, not live alerts.</p>
          {alerts.length ? (
            <div className="alert-list">
              {alerts.map((alert) => (
                <article className="alert-item" key={alert.id}>
                  <div className="alert-item-main">
                    <span className="alert-symbol"><CircleAlert size={16} /></span>
                    <div className="alert-content"><strong>{COMMODITY_LABELS[alert.id]}</strong><span>PHP {alert.latest.price.toFixed(2)}/kg · prior mean PHP {alert.average.toFixed(2)}</span><small>Detected {formatDate(alert.latest.date)} · {alert.preceding.length} previous records</small></div>
                    <span className={`alert-delta ${alert.difference >= 0 ? 'change-up' : 'change-down'}`}>{alert.difference > 0 ? '+' : ''}{alert.difference.toFixed(1)}%</span>
                  </div>
                  <AlertTrend series={[...alert.preceding, alert.latest]} />
                </article>
              ))}
            </div>
          ) : <div className="no-alerts"><Check size={16} />No observations cross the selected threshold.</div>}
        </section>
      </div>

      <section className="panel provenance-panel" id="provenance-summary">
        <div className="provenance-topline">
          <SectionHeading eyebrow="DATA TRUST" title="Provenance & verification" action={<button className="text-action" onClick={() => setProvenanceOpen(true)}>View Provenance Details <ArrowRight size={15} /></button>} />
          <p>A valid signature establishes integrity and authenticity relative to a trusted public key; it does not establish that source data is accurate.</p>
        </div>
        <div className="provenance-status-grid">
          <div className="provenance-status"><span className="status-icon status-good"><FileCheck2 size={16} /></span><span><strong>Commodity data</strong><small>Bundled dated project series</small></span><i className="status-tag status-good-tag">Available</i></div>
          <div className="provenance-status"><span className="status-icon status-warn"><Fuel size={16} /></span><span><strong>Fuel price data</strong><small>Report dates not verified for time series</small></span><i className="status-tag status-warn-tag">Limited</i></div>
          <div className="provenance-status"><span className="status-icon status-warn"><Wind size={16} /></span><span><strong>Weather data</strong><small>Climatological normals, not observations</small></span><i className="status-tag status-warn-tag">Proxy</i></div>
          <div className="provenance-status"><span className="status-icon status-good"><LockKeyhole size={16} /></span><span><strong>SHA-256 hash</strong><small>Local simulator; seeded demo manifests</small></span><i className="status-tag status-warn-tag">Demo</i></div>
          <div className="provenance-status"><span className="status-icon status-warn"><ShieldAlert size={16} /></span><span><strong>ECDSA P-256 signature</strong><small>No trusted public-key validation configured</small></span><i className="status-tag status-warn-tag">Unverified</i></div>
        </div>
      </section>

      {provenanceOpen && (
        <ProvenanceDetailsModal
          hashes={hashes}
          verificationDate={verificationDate}
          hashError={error}
          onClose={() => setProvenanceOpen(false)}
          onOpenLedger={() => { setProvenanceOpen(false); onNavigate('provenance'); }}
        />
      )}

      <footer className="overview-footer">
        <span>AgriTrace · P-256 Provenance</span>
        <span>Project data and seeded examples are distinguished throughout.</span>
        <button onClick={() => onNavigate('reports')}><Wheat size={14} /> Research reports</button>
      </footer>
    </div>
  );
}

function ProvenanceDetailsModal({ hashes, verificationDate, hashError, onClose, onOpenLedger }) {
  const files = [
    { name: 'pampanga_forecasts.csv', description: 'Bundled R forecast output; rows include provisional proxy-analysis caveats.' },
    { name: 'model_accuracy_metrics.csv', description: 'Bundled R evaluation output; metrics are marked provisional in the file.' },
    { name: 'model_diagnostics.csv', description: 'Bundled diagnostics output; source analysis scripts are not included.' },
    { name: 'price_spike_sensitivity.csv', description: 'Bundled sensitivity output; validation caveats are included in the CSV.' }
  ];

  return (
    <div className="provenance-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="provenance-modal" role="dialog" aria-modal="true" aria-labelledby="provenance-modal-title">
        <div className="provenance-modal-header">
          <div><span className="section-eyebrow">BUNDLED FILE RECORDS</span><h2 id="provenance-modal-title">Provenance details</h2></div>
          <button type="button" className="quiet-button" onClick={onClose} aria-label="Close provenance details">×</button>
        </div>
        <p className="provenance-modal-note">SHA-256 is calculated locally from the served CSV bytes. This confirms the bytes used for this display only; it does not establish source accuracy or authenticity.</p>
        <div className="provenance-file-list">
          {files.map((file) => (
            <article className="provenance-file" key={file.name}>
              <div><strong>{file.name}</strong><small>{file.description}</small></div>
              <code>{hashes[file.name] || (hashError ? 'Unavailable: file could not be loaded.' : 'Loading local hash…')}</code>
              <span>Signature: not supplied or verified</span>
            </article>
          ))}
        </div>
        <div className="provenance-modal-meta">
          <span><strong>Hash calculated</strong>{verificationDate ? new Date(verificationDate).toLocaleString() : 'Not available'}</span>
          <span><strong>Original raw source files</strong>Not included in this workspace</span>
          <span><strong>Processing history</strong>R scripts are not present; output caveats are retained in CSV metadata.</span>
        </div>
        <button type="button" className="text-action" onClick={onOpenLedger}>Open seeded batch ledger <ArrowRight size={15} /></button>
      </section>
    </div>
  );
}

export function SettingsView({ onNavigate, theme, onThemeChange }) {
  return (
    <div className="overview-page settings-page">
      <div className="page-intro"><div><div className="breadcrumb"><span>Workspace</span><span>/</span><strong>Settings</strong></div><h1>Workspace settings</h1><p>Review connected project sources and current verification limits.</p></div></div>
      <section className="panel settings-panel settings-appearance-panel">
        <SectionHeading eyebrow="APPEARANCE" title="Appearance / Theme" />
        <div className="settings-row settings-theme-row">
          {theme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
          <span className="settings-theme-copy">
            <strong>Display theme</strong>
            <small>Choose the light or dark appearance for this workspace.</small>
          </span>
          <div className="theme-mode-control">
            <span className={theme === 'light' ? 'theme-choice-active' : ''}>Light Mode</span>
            <button
              type="button"
              role="switch"
              aria-label="Dark Mode"
              aria-checked={theme === 'dark'}
              className="theme-switch"
              onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
            >
              <span className="theme-switch-thumb" />
            </button>
            <span className={theme === 'dark' ? 'theme-choice-active' : ''}>Dark Mode</span>
          </div>
        </div>
      </section>
      <section className="panel settings-panel">
        <SectionHeading eyebrow="DATA CONNECTIONS" title="Current workspace" />
        <div className="settings-row"><Database size={17} /><span><strong>Bundled project files</strong><small>Forecasts and model metrics served from public/data</small></span><span className="status-tag status-good-tag">Connected</span></div>
        <div className="settings-row"><LockKeyhole size={17} /><span><strong>Cryptographic verification</strong><small>Simulator only; connect a trusted public key and real verifier before treating signatures as verified.</small></span><span className="status-tag status-warn-tag">Demo</span></div>
        <div className="settings-row"><Thermometer size={17} /><span><strong>Weather and fuel predictors</strong><small>Needs observation-level dated source records before production correlations.</small></span><span className="status-tag status-warn-tag">Needs data</span></div>
        <button className="text-action settings-action" onClick={() => onNavigate('dashboard')}>Back to dashboard <ArrowRight size={15} /></button>
      </section>
    </div>
  );
}

export default OverviewDashboard;