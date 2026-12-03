import React from 'react';
import { 
  TrendingUp, 
  TrendingDown, 
  Activity, 
  ShieldCheck, 
  ShieldAlert, 
  Truck, 
  Fuel, 
  CloudRain, 
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Layers,
  Sparkles,
  Wheat,
  Award,
  Flame,
  Shield,
  DollarSign,
  Scale,
  FileSpreadsheet,
  CheckCircle2,
  Pencil,
  Save,
  X
} from 'lucide-react';
import { COMMODITIES_METADATA, PAMPANGA_DIESEL_BASELINE_PHP } from '../data/commoditiesData';
import { calculateFVLCTS } from '../utils/ias41Valuation';
import { parseCsv } from '../utils/csvParser';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  Legend,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';

const R_STRESS_COMMODITY_CODES = {
  onions_red: 'red_onions',
  rice_regular: 'regular_milled_rice',
  tomatoes: 'tomatoes'
};

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((first, second) => first - second);
  const position = (sorted.length - 1) * fraction;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const weight = position - lowerIndex;
  return sorted[lowerIndex] * (1 - weight) + sorted[upperIndex] * weight;
}

const ICON_MAP = {
  Sparkles: Sparkles,
  Layers: Layers,
  Wheat: Wheat,
  Award: Award,
  Flame: Flame,
  Shield: Shield
};

export default function DashboardView({ 
  onSelectCommodity, 
  batches, 
  circuitBreakerStatus, 
  onNavigate,
  marketPrices = {},
  dieselBaseline = PAMPANGA_DIESEL_BASELINE_PHP,
  onUpdateSpotPrice,
  onUpdateDieselBaseline,
  onTrackActivity
}) {
  // Aggregate IAS 41 Statistics
  const totalCarryingValue = batches.reduce((acc, b) => acc + (b.totalCarryingValuePhp || 0), 0);
  const totalGrossValue = batches.reduce((acc, b) => acc + (b.totalGrossValuePhp || 0), 0);
  const totalBioGainLoss = batches.reduce((acc, b) => acc + (b.financialLedger?.unrealizedBioGainLoss || 0), 0);
  const totalTonnageKg = batches.reduce((acc, b) => acc + b.quantityKg, 0);

  const verifiedCount = batches.filter(b => b.status === 'verified').length;
  const inTransitCount = batches.filter(b => b.status === 'in_transit').length;
  const flaggedCount = batches.filter(b => b.status === 'flagged').length;
  const deliveredCount = batches.filter(b => b.status === 'delivered').length;

  const liveCommodities = COMMODITIES_METADATA.map((commodity) => {
    const grossPrice = marketPrices[commodity.id] ?? commodity.currentPrice;
    const valuation = calculateFVLCTS(commodity.id, grossPrice);
    return {
      ...commodity,
      currentPrice: grossPrice,
      fvlctsPerKg: valuation.fvlctsPerKg,
      estimatedCostsToSellPerKg: valuation.costsBreakdown.totalCostsToSellPerKg
    };
  });
  const avgPrice = (liveCommodities.reduce((acc, c) => acc + c.currentPrice, 0) / liveCommodities.length).toFixed(1);
  const avgFvlcts = (liveCommodities.reduce((acc, c) => acc + c.fvlctsPerKg, 0) / liveCommodities.length).toFixed(1);
  const avgVolatility = (COMMODITIES_METADATA.reduce((acc, c) => acc + c.volatilityIndex, 0) / COMMODITIES_METADATA.length).toFixed(1);
  const [rStressValuations, setRStressValuations] = React.useState(null);
  const [rStressError, setRStressError] = React.useState('');
  const [editingCommodityId, setEditingCommodityId] = React.useState(null);
  const [spotPriceDraft, setSpotPriceDraft] = React.useState('');
  const [dieselPriceDraft, setDieselPriceDraft] = React.useState(String(dieselBaseline));
  const [priceEditorError, setPriceEditorError] = React.useState('');

  React.useEffect(() => {
    let active = true;
    const loadStressValuations = async () => {
      try {
        const response = await fetch('/data/pampanga_forecasts.csv');
        if (response.status === 404) {
          if (active) setRStressValuations({});
          return;
        }
        if (!response.ok) throw new Error(`Request failed with status ${response.status}.`);

        const { records } = parseCsv(await response.text());
        const valuations = {};
        Object.entries(R_STRESS_COMMODITY_CODES).forEach(([commodityId, code]) => {
          const forecastRows = records.filter((record) =>
            record.commodity === code &&
            record.split === 'Final Review' &&
            record.is_observed === 'FALSE' &&
            Number.isFinite(Number(record.ias41_fvlcts_php_kg))
          );
          const values = forecastRows.map((record) => Number(record.ias41_fvlcts_php_kg));
          if (values.length) {
            valuations[commodityId] = {
              lowerBound: percentile(values, 0.05),
              forecastCount: values.length,
              nrvRisk: forecastRows.some((record) => record.ias2_lcnrv_impairment_risk === 'TRUE')
            };
          }
        });

        if (active) setRStressValuations(valuations);
      } catch (error) {
        if (active) {
          setRStressError(`R stress valuation unavailable: ${error instanceof Error ? error.message : String(error)}`);
          setRStressValuations({});
        }
      }
    };

    loadStressValuations();
    return () => { active = false; };
  }, []);

  const stressChartData = liveCommodities
    .filter((commodity) => rStressValuations?.[commodity.id])
    .map((commodity) => ({
      commodity: commodity.name,
      currentCarryingValue: commodity.fvlctsPerKg,
      empiricalP05: rStressValuations[commodity.id].lowerBound
    }));

  return (
    <div className="space-y-6">
      {/* Top Banner: Early Warning & IAS 41 Compliance Banner */}
      <div className="bg-gradient-to-r from-emerald-950/40 via-slate-900/60 to-slate-900/80 border border-emerald-500/30 rounded-2xl p-4 sm:p-5 backdrop-blur-sm relative overflow-hidden shadow-lg">
        <div className="absolute top-0 right-0 -mt-4 -mr-4 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-emerald-400 shrink-0">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-emerald-300">
                  IAS 41 Agriculture & Fair Value Compliance System Active
                </h3>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  IFRS 13 Hierarchy: Level 1/2
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                All inventory and forward projections are measured at <strong>Fair Value Less Estimated Costs to Sell (FVLCTS)</strong>, separating biological assets (standing crops) from agricultural produce at point of harvest.
              </p>
            </div>
          </div>
          <button
            onClick={() => onNavigate('forecasting')}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer shrink-0"
          >
            <span>Fair Value Projections</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI Overview Grid (IAS 41 Financial & Operational Metrics) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Total Fair Value (FVLCTS) */}
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5 backdrop-blur-sm hover:border-slate-700/80 transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Total Asset Carrying Value</span>
            <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Scale className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-1">
            <span className="text-2xl font-bold text-slate-100 font-mono tracking-tight">
              PHP {(totalCarryingValue / 1000000).toFixed(2)}M
            </span>
            <span className="text-xs text-slate-400 font-mono">FVLCTS</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>Gross Market: PHP {(totalGrossValue / 1000000).toFixed(2)}M</span>
            <span className="text-emerald-400">IAS 41/IAS 2</span>
          </div>
        </div>

        {/* Metric 2: Unrealized Biological Transformation Gain/Loss */}
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5 backdrop-blur-sm hover:border-slate-700/80 transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">IAS 41 Fair Value Gain (P&L)</span>
            <span className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-400 font-mono tracking-tight">
              +PHP {(totalBioGainLoss / 1000).toFixed(1)}k
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              P&L RECOGNIZED
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-400 text-[11px]">
            Biological growth & point-of-harvest revaluation
          </div>
        </div>

        {/* Metric 3: Active Provenance Batches */}
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5 backdrop-blur-sm hover:border-slate-700/80 transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Active Supply Batches</span>
            <span className="p-2 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
              <Truck className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100 font-mono tracking-tight">{batches.length}</span>
            <span className="text-xs text-slate-400 font-mono">({(totalTonnageKg / 1000).toFixed(1)} MT)</span>
          </div>
          <div className="mt-2 flex items-center gap-2 text-[11px] font-mono">
            <span className="text-emerald-400">{verifiedCount + deliveredCount} Verified</span>
            <span className="text-slate-600">•</span>
            <span className="text-cyan-400">{inTransitCount} Transit</span>
            {flaggedCount > 0 && (
              <>
                <span className="text-slate-600">•</span>
                <span className="text-red-400">{flaggedCount} Flagged</span>
              </>
            )}
          </div>
        </div>

        {/* Metric 4: Exogenous Regressors */}
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5 backdrop-blur-sm hover:border-slate-700/80 transition-all shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Exogenous Shocks</span>
            <span className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Fuel className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400">Diesel 7d Lag</div>
              <div className="text-base font-bold text-slate-200 font-mono">PHP {dieselBaseline.toFixed(2)}/L</div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400">Rainfall 14d Lag</div>
              <div className="text-base font-bold text-slate-200 font-mono">185 mm</div>
            </div>
          </div>
          <div className="mt-2 text-xs text-amber-400 text-[11px] font-mono">
            Cost-to-sell transport impact: +₱0.45/kg
          </div>
          <div className="mt-2 inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[9px] font-semibold text-emerald-300">
            Dec 2026 DOE / DA Bantay Presyo Synced
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-rose-500/25 bg-slate-900/80 p-5 shadow-lg shadow-rose-950/10" aria-label="Pampanga IAS 41 and IAS 2 stress valuation comparison">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-100">Pampanga Portfolio — Worst-Case Stress Valuation</h2>
            <p className="mt-1 text-[11px] text-slate-400">
              Current carrying value vs. empirical P05 R forecast · PHP/kg · IAS 41 / IAS 2
            </p>
          </div>
          <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold text-rose-300">
            Lower-tail exposure
          </span>
        </div>
        <div className="h-64">
          {stressChartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stressChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="commodity" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 9 }}
                  tickFormatter={(value) => `₱${Number(value).toFixed(0)}`}
                />
                <Tooltip
                  contentStyle={{ background: '#020617', border: '1px solid #334155', borderRadius: 10, fontSize: 11 }}
                  formatter={(value, name) => [`PHP ${Number(value).toFixed(2)}/kg`, name]}
                />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Bar
                  dataKey="currentCarryingValue"
                  name="Current carrying value"
                  fill="#22d3ee"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="empiricalP05"
                  name="Empirical P05 stress"
                  fill="#fb7185"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              {rStressValuations === null ? 'Loading R forecast stress values…' : 'No Pampanga R stress values are available.'}
            </div>
          )}
        </div>
        <p className="mt-2 text-[10px] text-slate-500">
          P05 is the empirical 5th percentile of final-review, unobserved R FVLCTS forecasts; the bundled analysis is provisional.
        </p>
      </section>

      {/* Main Content: Commodity Valuation Portfolio & Provenance Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Commodity Market & Fair Value Cards */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Agricultural Asset Portfolio (IAS 41)</h2>
              <p className="text-xs text-slate-400">Gross active spot rates vs. Net Fair Value Less Costs to Sell (FVLCTS)</p>
              {rStressError && <p role="alert" className="mt-1 text-[10px] text-rose-300">{rStressError}</p>}
            </div>
            <button
              onClick={() => onNavigate('forecasting')}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-1 transition"
            >
              <span>Forecasting & Valuation Notes</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {liveCommodities.map((com) => {
              const Icon = ICON_MAP[com.iconName] || Wheat;
              const isPositive = com.priceChange7d >= 0;
              const stressValue = rStressValuations?.[com.id]?.lowerBound;
              const stressMargin = stressValue === undefined ? null : Number((stressValue - com.fvlctsPerKg).toFixed(2));

              return (
                <div
                  key={com.id}
                  onClick={() => {
                    onSelectCommodity(com.id);
                    onNavigate('forecasting');
                    onTrackActivity?.('commodity-switch', `Selected ${com.name}`, com.name, {
                      activeTab: 'forecasting',
                      selectedCommodityId: com.id
                    });
                  }}
                  className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 hover:border-emerald-500/40 hover:bg-slate-900/90 transition-all cursor-pointer group shadow-sm"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-emerald-400 group-hover:border-emerald-500/40 group-hover:text-emerald-300 transition">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-slate-100 group-hover:text-emerald-300 transition">
                          {com.name}
                        </h4>
                        <span className="text-[11px] text-slate-400">{com.variety}</span>
                      </div>
                    </div>

                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border bg-emerald-500/10 text-emerald-400 border-emerald-500/30">
                      {com.ias41Classification.replace('_', ' ')}
                    </span>
                  </div>

                  {/* Dual Valuation: Gross vs Net FVLCTS */}
                  <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-800/60 pt-3">
                    <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/60">
                      <div className="text-[10px] text-slate-400">Active Market Price</div>
                      <div className="text-base font-bold text-slate-200 font-mono">
                        PHP {com.currentPrice.toFixed(2)}
                      </div>
                      <div className={`text-[10px] font-mono mt-0.5 ${isPositive ? 'text-amber-400' : 'text-emerald-400'}`}>
                        {isPositive ? '+' : ''}{com.priceChange7d}% 7d
                      </div>
                      {com.priceBenchmarkNote && <div className="mt-1 text-[9px] leading-tight text-slate-500">{com.priceBenchmarkNote}</div>}
                    </div>

                    <div className="bg-emerald-950/20 p-2.5 rounded-xl border border-emerald-500/30">
                      <div className="text-[10px] text-emerald-400 font-medium">IAS 41 Net FVLCTS</div>
                      <div className="text-base font-bold text-emerald-300 font-mono">
                        PHP {com.fvlctsPerKg.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        -₱{com.estimatedCostsToSellPerKg.toFixed(2)} costs
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-950/20 p-2.5">
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium text-amber-200">
                        95% Lower-Bound Stress Valuation (IAS 41 / IAS 2)
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-amber-100">
                        {rStressValuations === null
                          ? 'Loading R forecast…'
                          : rStressValuations[com.id]
                            ? `PHP ${rStressValuations[com.id].lowerBound.toFixed(2)}/kg`
                            : 'R stress data unavailable'}
                      </div>
                      <div className="text-[9px] text-slate-500">
                        {rStressValuations?.[com.id]
                          ? `P05 margin vs current carrying: ${stressMargin < 0 ? '−' : '+'}₱${Math.abs(stressMargin).toFixed(2)}/kg · ${rStressValuations[com.id].forecastCount} rows`
                          : 'Empirical 5th percentile of final-review R FVLCTS forecasts'}
                      </div>
                    </div>
                    {rStressValuations?.[com.id] && (
                      <span className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-semibold ${
                        rStressValuations[com.id].nrvRisk
                          ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      }`}>
                        {rStressValuations[com.id].nrvRisk ? 'IAS 2 NRV risk' : 'No IAS 2 flag'}
                      </span>
                    )}
                  </div>

                  <div className="mt-3">
                    {editingCommodityId === com.id ? (
                      <form
                        onClick={(event) => event.stopPropagation()}
                        onSubmit={(event) => {
                          event.preventDefault();
                          const spot = Number(spotPriceDraft);
                          const diesel = Number(dieselPriceDraft);
                          if (!Number.isFinite(spot) || spot < 0 || !Number.isFinite(diesel) || diesel < 0) {
                            setPriceEditorError('Enter valid non-negative prices for both fields.');
                            return;
                          }
                          onUpdateSpotPrice?.(com.id, spot);
                          onUpdateDieselBaseline?.(diesel);
                          setPriceEditorError('');
                          setEditingCommodityId(null);
                        }}
                        className="space-y-2 rounded-xl border border-cyan-500/25 bg-slate-950/70 p-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-semibold text-cyan-200">Update Current Spot / Pump Cost</span>
                          <button type="button" aria-label="Close price editor" onClick={() => setEditingCommodityId(null)} className="text-slate-500 hover:text-white"><X className="h-3.5 w-3.5" /></button>
                        </div>
                        <label className="block text-[9px] text-slate-400">
                          Spot price (PHP/kg)
                          <input type="number" min="0" step="0.01" value={spotPriceDraft} onChange={(event) => setSpotPriceDraft(event.target.value)} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500" />
                        </label>
                        <label className="block text-[9px] text-slate-400">
                          Pampanga diesel baseline (PHP/L)
                          <input type="number" min="0" step="0.01" value={dieselPriceDraft} onChange={(event) => setDieselPriceDraft(event.target.value)} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500" />
                        </label>
                        <button type="submit" className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-2 text-[10px] font-bold text-slate-950 hover:bg-cyan-400"><Save className="h-3.5 w-3.5" /> Save &amp; Recalculate IAS Valuation</button>
                        {priceEditorError && <p role="alert" className="text-[10px] text-rose-300">{priceEditorError}</p>}
                      </form>
                    ) : (
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          setEditingCommodityId(com.id);
                          setSpotPriceDraft(com.currentPrice.toFixed(2));
                          setDieselPriceDraft(String(dieselBaseline));
                          setPriceEditorError('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[10px] font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200"
                      >
                        <Pencil className="h-3 w-3" /> Update Current Spot / Pump Cost
                      </button>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate max-w-[180px]">Region: {com.regions[0]}</span>
                    <span className="text-emerald-400 font-medium group-hover:translate-x-0.5 transition flex items-center gap-0.5">
                      Valuation Note <ChevronRight className="w-3 h-3" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 1 Col: Provenance Integrity & Circuit Breaker Health */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-100">Audit & Regulatory Status</h2>
            <button
              onClick={() => onNavigate('provenance')}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-1 transition"
            >
              <span>View Ledger</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5 space-y-4 backdrop-blur-sm">
            {/* Gate Circuit Breaker Card */}
            <div className={`p-4 rounded-xl border transition-all ${
              circuitBreakerStatus === 'HALTED'
                ? 'bg-red-950/40 border-red-500/50 text-red-200'
                : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
            }`}>
              <div className="flex items-center gap-3">
                <div className={`p-2 rounded-lg border ${
                  circuitBreakerStatus === 'HALTED'
                    ? 'bg-red-500/20 border-red-500/40 text-red-400'
                    : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                }`}>
                  {circuitBreakerStatus === 'HALTED' ? (
                    <ShieldAlert className="w-5 h-5 animate-bounce" />
                  ) : (
                    <ShieldCheck className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h4 className="text-sm font-semibold">
                    {circuitBreakerStatus === 'HALTED'
                      ? 'UPDATE BLOCKED (CIRCUIT HALT)'
                      : 'INTEGRITY VERIFIED'}
                  </h4>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {circuitBreakerStatus === 'HALTED'
                      ? 'Unauthorized data mutation intercepted. Model and financial ledger frozen.'
                      : 'All batch manifests validated against NIST P-256 signatures.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Quick Batch Health List */}
            <div className="space-y-2.5">
              <div className="text-xs font-medium text-slate-400 uppercase tracking-wider flex justify-between">
                <span>Active Batches (Point of Harvest)</span>
                <span className="font-mono text-[10px] text-emerald-400">IAS 41 $\rightarrow$ IAS 2</span>
              </div>

              {batches.slice(0, 3).map((b) => (
                <div
                  key={b.id}
                  onClick={() => onNavigate('provenance')}
                  className="p-3 bg-slate-950/60 border border-slate-800/80 hover:border-slate-700 rounded-xl transition cursor-pointer flex items-center justify-between"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-slate-200">{b.id}</span>
                      <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded border ${
                        b.status === 'verified'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : b.status === 'flagged'
                          ? 'bg-red-500/10 text-red-400 border-red-500/30'
                          : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                      }`}>
                        {b.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate max-w-[200px]">
                      {b.commodity} • Harvest: {b.harvestTimestamp.split(' ')[0]}
                    </p>
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-mono font-bold text-emerald-400">₱{b.fvlctsPerKg}/kg</div>
                    <div className="text-[10px] text-slate-500">PHP {(b.totalCarryingValuePhp / 1000).toFixed(0)}k FVLCTS</div>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={() => onNavigate('provenance')}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border border-slate-700/60 transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Test Circuit Breaker / Tampering</span>
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
