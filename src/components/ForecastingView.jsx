import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Sliders,
  Fuel,
  CloudRain,
  AlertTriangle,
  Info,
  Calendar,
  Sparkles,
  Award,
  CheckCircle2,
  Layers,
  RefreshCw,
  Scale,
  FileText,
  DollarSign,
  Activity,
  MapPin,
  Wind,
  ShieldCheck,
  X,
  Trash2
} from 'lucide-react';
import {
  COMMODITIES_METADATA,
  HISTORICAL_SERIES,
  PAMPANGA_DIESEL_BASELINE_PHP
} from '../data/commoditiesData';
import {
  WEATHER_STATIONS,
  FUEL_PAMPANGA_MUNICIPALITIES,
  COMMODITY_EXOGENOUS_SENSITIVITIES
} from '../data/weatherFuelData';
import {
  estimateMultivariatePrice,
  computeConfidenceIntervals,
  detectPriceSpike
} from '../utils/forecaster';
import {
  calculateFVLCTS,
  computeBiologicalGainLoss,
  generateIAS41DisclosureNote
} from '../utils/ias41Valuation';
import { parseAccuracyRecords, parseCsv } from '../utils/csvParser';
import { sha256Sync } from '../utils/cryptoSimulator';

const PIPELINE_CSV_FILES = [
  { key: 'forecasts', filename: 'pampanga_forecasts.csv' },
  { key: 'accuracy', filename: 'model_accuracy_metrics.csv' },
  { key: 'sensitivity', filename: 'price_spike_sensitivity.csv' },
  { key: 'diagnostics', filename: 'model_diagnostics.csv' }
];

const R_MODEL_OPTIONS = [
  { value: 'SARIMAX', label: 'SARIMAX' },
  { value: 'Prophet', label: 'Prophet' },
  { value: 'ETS', label: 'ETS' },
  { value: 'Naive', label: 'Naive' }
];

const R_COMMODITY_CODES = {
  onions_red: 'red_onions',
  rice_regular: 'regular_milled_rice',
  tomatoes: 'tomatoes'
};

const PIPELINE_TABLES = {
  forecasts: {
    title: 'R Forecasts',
    columns: [
      { key: 'week_start', label: 'Week' },
      { key: 'commodity', label: 'Commodity' },
      { key: 'model', label: 'Model' },
      { key: 'split', label: 'Split' },
      { key: 'actual_php_kg', label: 'Actual (PHP/kg)', format: formatPrice },
      { key: 'predicted_php_kg', label: 'Forecast (PHP/kg)', format: formatPrice },
      { key: 'ias41_fvlcts_php_kg', label: 'FVLCTS (PHP/kg)', format: formatPrice }
    ]
  },
  accuracy: {
    title: 'Accuracy Metrics',
    columns: [
      { key: 'commodity', label: 'Commodity' },
      { key: 'model', label: 'Model' },
      { key: 'split', label: 'Evaluation' },
      { key: 'observations', label: 'Rows' },
      { key: 'mae', label: 'MAE', format: formatMetric },
      { key: 'rmse', label: 'RMSE', format: formatMetric },
      { key: 'mape', label: 'MAPE', format: formatMetric },
      { key: 'mase', label: 'MASE', format: formatMetric }
    ]
  },
  sensitivity: {
    title: 'Price Spike Sensitivity',
    columns: [
      { key: 'commodity', label: 'Commodity' },
      { key: 'model', label: 'Model' },
      { key: 'threshold', label: 'Threshold', format: formatThreshold },
      { key: 'observations', label: 'Rows' },
      { key: 'true_positives', label: 'True +' },
      { key: 'false_positives', label: 'False +' },
      { key: 'false_negatives', label: 'False −' },
      { key: 'precision', label: 'Precision', format: formatMetric },
      { key: 'recall', label: 'Recall', format: formatMetric },
      { key: 'F1', label: 'F1', format: formatMetric }
    ]
  },
  diagnostics: {
    title: 'Model Diagnostics',
    columns: [
      { key: 'commodity', label: 'Commodity' },
      { key: 'model', label: 'Model' },
      { key: 'feature_mode', label: 'Features' },
      { key: 'ljung_box_stat_lag10', label: 'Ljung–Box (lag 10)', format: formatMetric },
      { key: 'ljung_box_p_value', label: 'p-value', format: formatMetric },
      { key: 'white_noise_residuals_p05', label: 'White noise (p < .05)' }
    ]
  }
};

function formatPrice(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : value;
}

function formatMetric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(3) : value;
}

function formatThreshold(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `${(parsed <= 1 ? parsed * 100 : parsed).toFixed(0)}%` : value;
}

function formatRate(value) {
  const parsed = numericCsvValue(value);
  return parsed === null ? '—' : `${(parsed <= 1 ? parsed * 100 : parsed).toFixed(1)}%`;
}

function normalizeCsvName(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getCsvField(record, aliases) {
  const keys = new Set(aliases.map(normalizeCsvName));
  const entry = Object.entries(record || {}).find(([key]) => keys.has(normalizeCsvName(key)));
  return entry ? entry[1] : undefined;
}

function normalizeSpikeThreshold(value) {
  const source = String(value ?? '').trim();
  let parsed = Number(source.replace(/%$/, ''));
  if (!Number.isFinite(parsed)) return null;
  if (source.endsWith('%') || parsed > 1) parsed /= 100;
  return Number(parsed.toFixed(4));
}

function normalizeHorizon(value) {
  const match = String(value ?? '').match(/\d+/);
  return match ? Number(match[0]) : null;
}

function getSensitivityMetric(record, metric) {
  const aliases = metric === 'f1' ? ['f1', 'f1_score', 'f1score'] : [metric];
  const rawValue = getCsvField(record, aliases);
  if (typeof rawValue === 'string' && rawValue.trim().endsWith('%')) {
    const percentage = Number(rawValue.trim().slice(0, -1));
    return Number.isFinite(percentage) ? percentage / 100 : null;
  }
  return numericCsvValue(rawValue);
}

function getSensitivityCount(record, count) {
  const aliases = {
    true_positives: ['true_positives', 'tp'],
    false_positives: ['false_positives', 'fp'],
    false_negatives: ['false_negatives', 'fn']
  };
  return numericCsvValue(getCsvField(record, aliases[count]));
}

function modelMatchesFamily(model, family) {
  const normalized = String(model || '').trim().toLowerCase();
  if (family === 'SARIMAX') return normalized.includes('sarimax');
  if (family === 'Prophet') return normalized.includes('prophet');
  if (family === 'ETS') return normalized === 'ets' || normalized.includes('holt') || normalized.includes('exponential smoothing');
  return normalized.includes('naive') && !normalized.includes('seasonal');
}

function findRModelName(records, commodityCode, family) {
  const models = [...new Set(
    records
      .filter((record) => normalizeCsvName(getCsvField(record, ['commodity'])) === normalizeCsvName(commodityCode) &&
        modelMatchesFamily(getCsvField(record, ['model']), family))
      .map((record) => record.model)
  )];
  if (family === 'Prophet') {
    return models.find((model) => model.trim().toLowerCase() === 'meta prophet') ||
      models.find((model) => model.trim().toLowerCase() === 'prophet') ||
      models[0] ||
      null;
  }
  if (family === 'Naive') {
    return models.find((model) => model.trim().toLowerCase() === 'naive') || null;
  }
  return models[0] || null;
}

function findSensitivityRecord(records, {
  commodityCode,
  commodityName,
  modelFamily,
  preferredModelName,
  threshold,
  activeHorizon
}) {
  const commodityNames = new Set([normalizeCsvName(commodityCode), normalizeCsvName(commodityName)]);
  const matchingRows = records.filter((record) =>
    commodityNames.has(normalizeCsvName(getCsvField(record, ['commodity']))) &&
    modelMatchesFamily(getCsvField(record, ['model']), modelFamily) &&
    normalizeSpikeThreshold(getCsvField(record, ['threshold', 'spike_threshold'])) === threshold
  );
  const preferredRows = matchingRows.filter((record) =>
    normalizeCsvName(getCsvField(record, ['model'])) === normalizeCsvName(preferredModelName)
  );
  const modelRows = preferredRows.length ? preferredRows : matchingRows;
  const finalReviewRows = modelRows.filter((record) =>
    normalizeCsvName(getCsvField(record, ['split'])) === 'finalreview'
  );
  const rows = finalReviewRows.length ? finalReviewRows : modelRows;
  if (!rows.length) return null;

  const horizon = (record) => normalizeHorizon(
    getCsvField(record, ['horizon', 'h', 'forecast_horizon', 'horizon_weeks', 'week_ahead'])
  );
  return rows.find((record) => horizon(record) === activeHorizon) ||
    rows.find((record) => horizon(record) === 1) ||
    rows.find((record) => horizon(record) === 4) ||
    rows.find((record) => horizon(record) === null) ||
    rows[0];
}

function formatSensitivityMetric(record, metric) {
  const value = getSensitivityMetric(record, metric);
  if (value !== null) return formatRate(value);
  const truePositives = getSensitivityCount(record, 'true_positives');
  const falsePositives = getSensitivityCount(record, 'false_positives');
  return truePositives === 0 && falsePositives === 0 ? 'N/A (0 alerts)' : '—';
}

function numericCsvValue(value) {
  if (value === undefined || value === null) return null;
  const source = String(value).trim();
  if (!source || source.toLowerCase() === 'na') return null;
  const parsed = Number(source.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function formatSensitivityCount(record, count) {
  const value = getSensitivityCount(record, count);
  return value === null ? '—' : value.toLocaleString();
}

function readConfidenceBound(record, side) {
  const key = Object.keys(record).find((header) => {
    const normalized = header.toLowerCase().replace(/[^a-z0-9]/g, '');
    return normalized.startsWith(side) && (normalized.includes('95') || normalized.includes('ci'));
  });
  return key ? numericCsvValue(record[key]) : null;
}

function getChartWeekDate(weekStart) {
  const date = new Date(`${weekStart}T00:00:00.000Z`);
  // Align Monday-start R weeks with the simulator's Saturday week labels.
  date.setUTCDate(date.getUTCDate() + 5);
  return date.toISOString().slice(0, 10);
}

function parsePipelineCsv(fileName, text, origin) {
  const file = PIPELINE_CSV_FILES.find((item) => item.filename.toLowerCase() === fileName.toLowerCase());
  if (!file) {
    throw new Error('Choose pampanga_forecasts.csv, model_accuracy_metrics.csv, price_spike_sensitivity.csv, or model_diagnostics.csv.');
  }

  const { headers, records } = parseCsv(text);
  const normalizedHeaders = headers.map((header) => header.toLowerCase().replace(/[^a-z0-9]/g, ''));
  let accuracyRows;

  if (file.key === 'forecasts' && !normalizedHeaders.includes('predictedphpkg')) {
    throw new Error('Forecast CSV must include a predicted_php_kg column.');
  }
  if (file.key === 'accuracy') {
    accuracyRows = parseAccuracyRecords(headers, records);
    if (!accuracyRows.length) {
      throw new Error('No supported MAE, RMSE, MAPE, or MASE values were found.');
    }
  }
  if (file.key === 'sensitivity' && !normalizedHeaders.includes('threshold')) {
    throw new Error('Sensitivity CSV must include a threshold column.');
  }

  return {
    ...file,
    filename: fileName,
    origin,
    rowCount: records.length,
    records,
    accuracyRows
  };
}

async function fetchBundledPipelineFiles() {
  const results = await Promise.all(PIPELINE_CSV_FILES.map(async (file) => {
    try {
      const response = await fetch(`/data/${file.filename}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Request failed with status ${response.status}.`);
      return parsePipelineCsv(file.filename, await response.text(), 'bundled');
    } catch (error) {
      return {
        key: file.key,
        error: `${file.filename}: ${error instanceof Error ? error.message : String(error)}`
      };
    }
  }));
  return {
    files: results.filter((result) => result && !result.error),
    errors: results.filter((result) => result?.error).map((result) => result.error)
  };
}

function PipelineTable({ id, title, rows, columns }) {
  return (
    <div id={id} className="space-y-2">
      <h3 className="text-xs font-semibold text-slate-800">{title}</h3>
      <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-max text-left text-xs font-mono">
          <thead className="sticky top-0 bg-white text-slate-600">
            <tr>
              {columns.map((column) => (
                <th key={column.key} className="whitespace-nowrap px-3 py-2">{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-slate-600">
            {rows.slice(0, 50).map((row, index) => (
              <tr key={`${title}-${index}`} className="hover:bg-slate-50">
                {columns.map((column) => {
                  const value = row[column.key];
                  const displayValue = value === undefined || value === null || value === '' || value === 'NA'
                    ? '—'
                    : column.format ? column.format(value) : value;
                  return <td key={column.key} className="whitespace-nowrap px-3 py-2">{displayValue}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > 50 && (
          <p className="border-t border-slate-200 px-3 py-2 text-[10px] text-slate-500">
            Showing 50 of {rows.length} rows.
          </p>
        )}
      </div>
    </div>
  );
}

export default function ForecastingView({
  selectedCommodityId,
  onSelectCommodity,
  defenseTourStep,
  marketPrices = {},
  dieselBaseline = PAMPANGA_DIESEL_BASELINE_PHP,
  onTrackActivity,
  customDatasets = [],
  onRegisterCustomDataset,
  onRemoveCustomDataset,
  focusedCustomHash,
  onCustomFocusConsumed,
  focusedPipelineKey,
  onPipelineFocusConsumed,
  restoreState
}) {
  const [commodityId, setCommodityId] = useState(selectedCommodityId || 'onions_red');
  const [modelType, setModelType] = useState('sarimax');
  const [horizon, setHorizon] = useState(4); // 1 to 12 weeks
  const [valuationMode, setValuationMode] = useState('fvlcts'); // 'fvlcts' | 'gross'
  const [showDisclosureModal, setShowDisclosureModal] = useState(false);
  const [pipelineData, setPipelineData] = useState({});
  const [customCsvFiles, setCustomCsvFiles] = useState([]);
  const [pipelineError, setPipelineError] = useState('');
  const [hidePipelineBadges, setHidePipelineBadges] = useState(false);
  const [removedPipelineKeys, setRemovedPipelineKeys] = useState([]);
  const [isReloadingBundled, setIsReloadingBundled] = useState(false);
  const [showRawCsvTables, setShowRawCsvTables] = useState(false);
  const [rModel, setRModel] = useState('SARIMAX');
  const [spikeThreshold, setSpikeThreshold] = useState(0.1);
  const removedPipelineKeysRef = React.useRef(new Set());

  // Multivariate Exogenous Parameter Controls
  const [dieselPricePhp, setDieselPricePhp] = useState(dieselBaseline);
  const [weatherStationId, setWeatherStationId] = useState('clark');
  const [rainfallAnomalyMm, setRainfallAnomalyMm] = useState(0); // -100 to +250 mm
  const [typhoonSeverity, setTyphoonSeverity] = useState('NORMAL'); // 'NORMAL' | 'WARNING' | 'SEVERE'
  const stressLogTimerRef = React.useRef(null);

  const trackForecastActivity = (action, summary, forecast = {}) => {
    const { dataset, ...forecastChanges } = forecast;
    const restoredForecast = {
      commodityId,
      modelType,
      rModel,
      horizon,
      valuationMode,
      spikeThreshold,
      dieselPricePhp,
      weatherStationId,
      rainfallAnomalyMm,
      typhoonSeverity,
      ...forecastChanges
    };
    const activityCommodity = COMMODITIES_METADATA.find((item) => item.id === restoredForecast.commodityId);
    onTrackActivity?.(action, summary, activityCommodity?.name || commodity.name, {
      activeTab: 'forecasting',
      selectedCommodityId: restoredForecast.commodityId,
      forecast: restoredForecast,
      ...(dataset ? { dataset } : {})
    });
  };

  const queueStressActivity = (summary, forecast) => {
    if (!onTrackActivity) return;
    window.clearTimeout(stressLogTimerRef.current);
    stressLogTimerRef.current = window.setTimeout(() => {
      trackForecastActivity('stress-simulation', summary, forecast);
    }, 500);
  };

  React.useEffect(() => {
    let active = true;
    const loadBundledFiles = async () => {
      const { files, errors } = await fetchBundledPipelineFiles();

      if (!active) return;
      setPipelineData((previous) => files.reduce((loaded, file) => {
        if (!removedPipelineKeysRef.current.has(file.key) && loaded[file.key]?.origin !== 'upload') {
          loaded[file.key] = file;
        }
        return loaded;
      }, { ...previous }));
      if (errors.length) setPipelineError(errors.join(' '));
    };

    loadBundledFiles();
    return () => { active = false; };
  }, []);

  React.useEffect(() => {
    if (selectedCommodityId && selectedCommodityId !== commodityId) {
      setCommodityId(selectedCommodityId);
    }
  }, [selectedCommodityId]);

  React.useEffect(() => {
    setDieselPricePhp(dieselBaseline);
  }, [dieselBaseline]);

  React.useEffect(() => () => window.clearTimeout(stressLogTimerRef.current), []);

  React.useEffect(() => {
    const additionalPipelineFiles = [];
    const additionalCustomFiles = [];
    const errors = [];
    customDatasets.forEach((file) => {
      try {
        const { headers, records } = parseCsv(file.text);
        if (!headers.length || !records.length) throw new Error('CSV must include headers and at least one data row.');
        const knownFile = PIPELINE_CSV_FILES.find((item) => item.filename.toLowerCase() === file.filename.toLowerCase());
        if (knownFile) {
          additionalPipelineFiles.push({ ...parsePipelineCsv(file.filename, file.text, 'upload'), hash: file.hash });
        } else {
          additionalCustomFiles.push({ ...file, headers, records, rowCount: records.length });
        }
      } catch (error) {
        errors.push(`${file.filename}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });

    if (additionalPipelineFiles.length) {
      setPipelineData((previous) => additionalPipelineFiles.reduce((loaded, file) => {
        removedPipelineKeysRef.current.delete(file.key);
        loaded[file.key] = file;
        return loaded;
      }, { ...previous }));
    }
    if (additionalCustomFiles.length) {
      setCustomCsvFiles((previous) => {
        const byHash = new Map(previous.map((file) => [file.hash, file]));
        additionalCustomFiles.forEach((file) => byHash.set(file.hash, file));
        return [...byHash.values()];
      });
    }
    if (additionalPipelineFiles.length || additionalCustomFiles.length) setShowRawCsvTables(true);
    if (errors.length) setPipelineError(errors.join(' '));
  }, [customDatasets]);

  const baseCommodity = COMMODITIES_METADATA.find(c => c.id === commodityId) || COMMODITIES_METADATA[0];
  const liveGrossPrice = marketPrices[commodityId] ?? baseCommodity.currentPrice;
  const liveValuation = useMemo(() => calculateFVLCTS(commodityId, liveGrossPrice, 10000), [commodityId, liveGrossPrice]);
  const commodity = useMemo(() => ({
    ...baseCommodity,
    currentPrice: liveGrossPrice,
    fvlctsPerKg: liveValuation.fvlctsPerKg,
    estimatedCostsToSellPerKg: liveValuation.costsBreakdown.totalCostsToSellPerKg
  }), [baseCommodity, liveGrossPrice, liveValuation]);
  const rawSeries = HISTORICAL_SERIES[commodityId] || HISTORICAL_SERIES.onions_red;
  const station = WEATHER_STATIONS.find(s => s.id === weatherStationId) || WEATHER_STATIONS[0];
  const sensitivities = COMMODITY_EXOGENOUS_SENSITIVITIES[commodityId] || COMMODITY_EXOGENOUS_SENSITIVITIES.onions_red;

  // Compute Multivariate Estimation
  const {
    chartData,
    estimationResult,
    currentPrice,
    finalForecastPrice,
    spikeInfo,
    valuationBreakdown,
    bioGainLoss
  } = useMemo(() => {
    const historicalPrices = rawSeries.map(item => 
      valuationMode === 'fvlcts' ? (item.fvlcts || item.price * 0.94) : item.price
    );
    const liveCurrentPrice = valuationMode === 'fvlcts' ? commodity.fvlctsPerKg : commodity.currentPrice;
    if (historicalPrices.length) historicalPrices[historicalPrices.length - 1] = liveCurrentPrice;

    const result = estimateMultivariatePrice({
      series: historicalPrices,
      commodityId,
      commodityName: commodity.name,
      horizon,
      modelType,
      dieselPricePhp,
      baseDieselPricePhp: dieselBaseline,
      weatherStationId,
      typhoonSeverity,
      rainfallAnomalyMm
    });

    const activeProjected = valuationMode === 'fvlcts' ? result.fvlctsPoints : result.projectedPoints;
    const intervals = computeConfidenceIntervals(historicalPrices, activeProjected);

    const points = [];

    // Historical Points
    rawSeries.forEach((item, index) => {
      const historicalValue = valuationMode === 'fvlcts' ? (item.fvlcts || item.price * 0.94) : item.price;
      const displayPrice = index === rawSeries.length - 1 ? liveCurrentPrice : historicalValue;
      points.push({
        period: item.period,
        date: item.date,
        historical: Number(displayPrice.toFixed(2)),
        forecast: null,
        baseline: null,
        lower95: null,
        upper95: null,
        isForecast: false,
        dieselLag7: item.dieselLag7,
        rainfallLag14: item.rainfallLag14
      });
    });

    // Anchor connection
    const lastHist = points[points.length - 1];
    const currP = historicalPrices[historicalPrices.length - 1];
    lastHist.forecast = lastHist.historical;
    lastHist.baseline = lastHist.historical;
    lastHist.lower95 = lastHist.historical;
    lastHist.upper95 = lastHist.historical;

    // Projected Forecast Points
    result.componentAttribution.forEach((attr, idx) => {
      const step = idx + 1;
      const fVal = valuationMode === 'fvlcts' ? attr.fvlcts : attr.finalMultivariate;
      const bVal = valuationMode === 'fvlcts' ? (attr.basePrice * 0.94) : attr.basePrice;
      const interval = intervals[idx];
      const forecastDate = new Date(`${lastHist.date}T00:00:00.000Z`);
      forecastDate.setUTCDate(forecastDate.getUTCDate() + step * 7);

      points.push({
        period: `+${step}w`,
        date: forecastDate.toISOString().slice(0, 10),
        historical: null,
        forecast: Number(fVal.toFixed(2)),
        baseline: Number(bVal.toFixed(2)),
        lower95: interval.lower95,
        upper95: interval.upper95,
        fuelDelta: attr.fuelDeltaPhp,
        weatherDelta: attr.weatherDeltaPhp,
        isForecast: true
      });
    });

    const finalP = activeProjected[activeProjected.length - 1];
    const spike = detectPriceSpike(currP, finalP);

    const valBreakdown = calculateFVLCTS(commodityId, commodity.currentPrice, 10000);
    const bioGL = computeBiologicalGainLoss({
      quantityKg: 10000,
      initialFVLCTSPerKg: currP,
      currentFVLCTSPerKg: finalP,
      stage: commodity.ias41Classification
    });

    return {
      chartData: points,
      estimationResult: result,
      currentPrice: currP,
      finalForecastPrice: finalP,
      spikeInfo: spike,
      valuationBreakdown: valBreakdown,
      bioGainLoss: bioGL
    };
  }, [
    commodityId, 
    modelType, 
    horizon, 
    dieselPricePhp, 
    dieselBaseline,
    weatherStationId, 
    rainfallAnomalyMm, 
    typhoonSeverity, 
    valuationMode, 
    rawSeries, 
    commodity
  ]);

  const rCommodityCode = R_COMMODITY_CODES[commodityId];
  const allPipelineRecords = [
    ...(pipelineData.forecasts?.records || []),
    ...(pipelineData.accuracy?.records || []),
    ...(pipelineData.sensitivity?.records || []),
    ...(pipelineData.diagnostics?.records || [])
  ];
  const selectedRModelName = findRModelName(allPipelineRecords, rCommodityCode, rModel);
  const selectedAccuracyRecord = (pipelineData.accuracy?.records || []).find((record) =>
    record.commodity === rCommodityCode &&
    record.model === selectedRModelName &&
    record.split === 'Final Review' &&
    record.evaluation_scope === 'all_weekly_grid'
  ) || (pipelineData.accuracy?.records || []).find((record) =>
    record.commodity === rCommodityCode && record.model === selectedRModelName
  );
  const accuracyRowsForCommodity = (pipelineData.accuracy?.records || []).filter((record) =>
    record.commodity === rCommodityCode &&
    record.split === 'Final Review' &&
    record.evaluation_scope === 'all_weekly_grid'
  );
  const rForecastRows = (pipelineData.forecasts?.records || []).filter((record) =>
    record.commodity === rCommodityCode &&
    record.model === selectedRModelName &&
    record.split === 'Final Review' &&
    record.week_start > rawSeries[rawSeries.length - 1].date &&
    numericCsvValue(record.predicted_php_kg) !== null
  );
  const sensitivityRecords = pipelineData.sensitivity?.records || [];
  const findSelectedSensitivityRecord = (threshold) => findSensitivityRecord(sensitivityRecords, {
    commodityCode: rCommodityCode,
    commodityName: commodity.name,
    modelFamily: rModel,
    preferredModelName: selectedRModelName,
    threshold,
    activeHorizon: horizon
  });
  const selectedSensitivityRecord = findSelectedSensitivityRecord(spikeThreshold);
  const accuracyBenchmarkData = ['SARIMAX', 'Prophet', 'Naive'].map((family) => {
    const records = pipelineData.accuracy?.records || [];
    const modelName = findRModelName(records, rCommodityCode, family);
    const record = records.find((item) =>
      item.commodity === rCommodityCode &&
      item.model === modelName &&
      item.split === 'Final Review' &&
      item.evaluation_scope === 'all_weekly_grid'
    );
    return {
      model: family,
      RMSE: numericCsvValue(record?.RMSE),
      MASE: numericCsvValue(record?.MASE)
    };
  });
  const spikeSensitivityChartData = [0.05, 0.1, 0.15].map((threshold) => {
    const record = findSelectedSensitivityRecord(threshold);
    const toRate = (value) => {
      const parsed = numericCsvValue(value);
      return parsed === null ? null : parsed > 1 ? parsed / 100 : parsed;
    };
    return {
      threshold: formatThreshold(threshold),
      Precision: toRate(getSensitivityMetric(record, 'precision')),
      Recall: toRate(getSensitivityMetric(record, 'recall')),
      'F1-Score': toRate(getSensitivityMetric(record, 'f1'))
    };
  });
  const selectedDiagnosticRecords = (pipelineData.diagnostics?.records || []).filter((record) =>
    record.commodity === rCommodityCode && record.model === selectedRModelName
  );
  const accuracyMetricCards = ['MAE', 'RMSE', 'MAPE', 'MASE'].map((metric) => {
    const value = numericCsvValue(selectedAccuracyRecord?.[metric]);
    const comparisonValues = accuracyRowsForCommodity
      .map((record) => numericCsvValue(record[metric]))
      .filter((entry) => entry !== null);
    const maximum = Math.max(...comparisonValues, 0);
    return {
      metric,
      value,
      width: value === null || maximum === 0 ? 0 : Math.min(100, (value / maximum) * 100)
    };
  });

  const interactiveChartData = useMemo(() => {
    const pointsByDate = new Map(chartData.map((point) => [point.date, { ...point }]));
    const rmse = numericCsvValue(selectedAccuracyRecord?.RMSE);

    rForecastRows.forEach((record) => {
      const grossForecast = numericCsvValue(record.predicted_php_kg);
      const forecast = valuationMode === 'fvlcts'
        ? numericCsvValue(record.ias41_fvlcts_php_kg) ?? grossForecast
        : grossForecast;
      const scale = grossForecast ? forecast / grossForecast : 1;
      const lower = readConfidenceBound(record, 'lower');
      const upper = readConfidenceBound(record, 'upper');
      const chartDate = getChartWeekDate(record.week_start);
      const point = pointsByDate.get(chartDate) || {
        period: chartDate.slice(5),
        date: chartDate,
        historical: null,
        forecast: null,
        baseline: null,
        lower95: null,
        upper95: null,
        isForecast: true
      };

      point.rForecast = forecast;
      point.rWeekStart = record.week_start;
      point.rLower95 = lower ?? (rmse === null ? null : forecast - 1.96 * rmse * scale);
      point.rUpper95 = upper ?? (rmse === null ? null : forecast + 1.96 * rmse * scale);
      pointsByDate.set(chartDate, point);
    });

    return [...pointsByDate.values()].sort((first, second) => first.date.localeCompare(second.date));
  }, [chartData, rForecastRows, selectedAccuracyRecord, valuationMode]);

  const resetExogenousDefaults = () => {
    setDieselPricePhp(dieselBaseline);
    setWeatherStationId('clark');
    setRainfallAnomalyMm(0);
    setTyphoonSeverity('NORMAL');
    setHorizon(4);
    trackForecastActivity('stress-simulation', 'Reset exogenous stress controls', {
      dieselPricePhp: dieselBaseline,
      weatherStationId: 'clark',
      rainfallAnomalyMm: 0,
      typhoonSeverity: 'NORMAL',
      horizon: 4
    });
  };

  const handlePipelineFiles = async (event) => {
    const input = event.currentTarget;
    const files = Array.from(input.files || []);
    if (!files.length) return;

    const errors = [];
    const parsedFiles = [];
    for (const file of files) {
      try {
        const text = await file.text();
        const parsed = parsePipelineCsv(file.name, text, 'upload');
        const hash = sha256Sync(text);
        parsedFiles.push({ ...parsed, hash, text });
      } catch (error) {
        errors.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (parsedFiles.length) {
      parsedFiles.forEach((file) => removedPipelineKeysRef.current.delete(file.key));
      setRemovedPipelineKeys([...removedPipelineKeysRef.current]);
      setPipelineData((previous) => parsedFiles.reduce((loaded, file) => {
        const pipelineFile = { ...file };
        delete pipelineFile.text;
        loaded[file.key] = pipelineFile;
        return loaded;
      }, { ...previous }));
      parsedFiles.forEach((file) => {
        if (onRegisterCustomDataset) {
          onRegisterCustomDataset({ filename: file.filename, text: file.text, source: 'upload' });
        } else {
          try {
            window.localStorage.setItem(`variance:custom-csv:${file.hash}`, file.text);
          } catch (error) {
            errors.push(`${file.filename}: loaded, but could not be saved for history restore (${error instanceof Error ? error.message : String(error)}).`);
          }
          trackForecastActivity('csv-load', `Loaded ${file.filename} (${file.rowCount} rows)`, {
            dataset: { type: 'custom', hash: file.hash, filename: file.filename }
          });
        }
      });
    }
    setPipelineError(errors.join(' '));
    input.value = '';
  };

  const removePipelineFile = (key) => {
    const file = pipelineData[key];
    if (file?.origin === 'upload' && file.hash) onRemoveCustomDataset?.(file.hash);
    removedPipelineKeysRef.current.add(key);
    setRemovedPipelineKeys([...removedPipelineKeysRef.current]);
    if (loadedPipelineFiles.length === 1) setHidePipelineBadges(false);
    setPipelineData((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  };

  const clearAllPipelineFiles = () => {
    PIPELINE_CSV_FILES.forEach((file) => removedPipelineKeysRef.current.add(file.key));
    customCsvFiles.forEach((file) => onRemoveCustomDataset?.(file.hash));
    Object.values(pipelineData).forEach((file) => {
      if (file.origin === 'upload' && file.hash) onRemoveCustomDataset?.(file.hash);
    });
    setRemovedPipelineKeys([...removedPipelineKeysRef.current]);
    setHidePipelineBadges(false);
    setPipelineData({});
    setCustomCsvFiles([]);
  };

  const reloadBundledPipelineFiles = async () => {
    setIsReloadingBundled(true);
    try {
      const { files, errors } = await fetchBundledPipelineFiles();
      removedPipelineKeysRef.current.clear();
      setRemovedPipelineKeys([]);
      setPipelineData(Object.fromEntries(files.map((file) => [file.key, file])));
      setPipelineError(errors.join(' '));
    } catch (error) {
      setPipelineError(`Unable to reload bundled R CSVs: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsReloadingBundled(false);
    }
  };

  React.useEffect(() => {
    if (!focusedPipelineKey) return undefined;
    let active = true;
    const focusPipeline = async () => {
      if (!pipelineData[focusedPipelineKey]) {
        const bundledFile = PIPELINE_CSV_FILES.find((file) => file.key === focusedPipelineKey);
        if (bundledFile) {
          try {
            const response = await fetch(`/data/${bundledFile.filename}`);
            if (!response.ok) throw new Error(`Request failed with status ${response.status}.`);
            const loaded = parsePipelineCsv(bundledFile.filename, await response.text(), 'bundled');
            if (active) {
              removedPipelineKeysRef.current.delete(loaded.key);
              setPipelineData((previous) => ({ ...previous, [loaded.key]: loaded }));
            }
          } catch (error) {
            if (active) setPipelineError(`${bundledFile.filename}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      if (active) {
        window.setTimeout(() => {
          document.getElementById('r-pipeline-outputs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          onPipelineFocusConsumed?.();
        }, 0);
      }
    };
    focusPipeline();
    return () => { active = false; };
  }, [focusedPipelineKey, pipelineData, onPipelineFocusConsumed]);

  React.useEffect(() => {
    if (!focusedCustomHash) return undefined;
    const datasetLoaded = customCsvFiles.some((file) => file.hash === focusedCustomHash) ||
      Object.values(pipelineData).some((file) => file.hash === focusedCustomHash);
    if (!datasetLoaded) return undefined;
    setShowRawCsvTables(true);
    const timer = window.setTimeout(() => {
      const target = document.getElementById(`custom-csv-${focusedCustomHash}`) ||
        document.getElementById('r-pipeline-outputs');
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onCustomFocusConsumed?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusedCustomHash, customCsvFiles, pipelineData, onCustomFocusConsumed]);

  React.useEffect(() => {
    if (!restoreState) return;
    if (restoreState.commodityId) setCommodityId(restoreState.commodityId);
    if (restoreState.modelType) setModelType(restoreState.modelType);
    if (restoreState.rModel) setRModel(restoreState.rModel);
    if (Number.isFinite(restoreState.horizon)) setHorizon(restoreState.horizon);
    if (restoreState.valuationMode) setValuationMode(restoreState.valuationMode);
    if (Number.isFinite(restoreState.spikeThreshold)) setSpikeThreshold(restoreState.spikeThreshold);
    if (Number.isFinite(restoreState.dieselPricePhp)) setDieselPricePhp(restoreState.dieselPricePhp);
    if (restoreState.weatherStationId) setWeatherStationId(restoreState.weatherStationId);
    if (Number.isFinite(restoreState.rainfallAnomalyMm)) setRainfallAnomalyMm(restoreState.rainfallAnomalyMm);
    if (restoreState.typhoonSeverity) setTyphoonSeverity(restoreState.typhoonSeverity);
  }, [restoreState]);

  const loadedPipelineFiles = Object.values(pipelineData);
  const loadedFileCount = loadedPipelineFiles.length + customCsvFiles.length;

  const disclosureNote = generateIAS41DisclosureNote({
    commodityName: commodity.name,
    stage: commodity.ias41Classification,
    quantityKg: 10000,
    grossMarketPrice: commodity.currentPrice,
    fvlctsPerKg: valuationBreakdown.fvlctsPerKg,
    fairValueAdjustment: bioGainLoss.totalFairValueAdjustment
  });

  return (
    <div className="space-y-6">
      {/* Top Header & Core Selectors */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{commodity.name} Multivariate Price Estimation</h1>
            <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 border border-emerald-500/30">
              DOE Fuel + PAGASA Weather Integrated
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl">
            Historical project data through May 30, 2026. Forecasts use editable spot-price and driver inputs; these are simulations, not a live market feed.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Dual Valuation Mode Toggle */}
          <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200 text-xs font-mono">
            <button
              onClick={() => {
                setValuationMode('fvlcts');
                trackForecastActivity('valuation-mode', 'Switched to IAS 41 FVLCTS valuation', { valuationMode: 'fvlcts' });
              }}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer font-semibold ${
                valuationMode === 'fvlcts'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              IAS 41 FVLCTS (Net)
            </button>
            <button
              onClick={() => {
                setValuationMode('gross');
                trackForecastActivity('valuation-mode', 'Switched to gross spot valuation', { valuationMode: 'gross' });
              }}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer font-semibold ${
                valuationMode === 'gross'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              DA/PSA Spot (Gross)
            </button>
          </div>

          {/* Commodity Dropdown */}
          <select
            value={commodityId}
            onChange={(e) => {
              setCommodityId(e.target.value);
              onSelectCommodity && onSelectCommodity(e.target.value);
              trackForecastActivity('commodity-switch', `Selected ${COMMODITIES_METADATA.find((item) => item.id === e.target.value)?.name || e.target.value}`, {
                commodityId: e.target.value
              });
            }}
            className="bg-white border border-slate-300 text-slate-800 text-xs rounded-xl px-3 py-2 focus:ring-2 focus:ring-emerald-500 focus:outline-none cursor-pointer font-medium"
          >
            {COMMODITIES_METADATA.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.variety})
              </option>
            ))}
          </select>

          {/* Model Selector */}
          <select
            value={modelType}
            onChange={(e) => {
              setModelType(e.target.value);
              trackForecastActivity('model-switch', `Switched simulator model to ${e.target.options[e.target.selectedIndex].text}`, {
                modelType: e.target.value
              });
            }}
            className="bg-emerald-50 border border-emerald-500/40 text-emerald-800 text-xs rounded-xl px-3 py-2 focus:ring-2 focus:ring-emerald-500 focus:outline-none cursor-pointer font-medium"
          >
            <option value="sarimax">SARIMAX (auto.arima + xreg)</option>
            <option value="prophet">Meta Prophet (Additive GAM)</option>
            <option value="holt_winters">Holt-Winters Double Exponential</option>
            <option value="naive">Naive Baseline (y[t-1])</option>
          </select>
        </div>
      </div>

      {/* Driver Summary & Exogenous Metric Ribbons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Current vs Multivariate Projected */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 backdrop-blur-sm shadow-sm space-y-1">
          <div className="text-[11px] text-slate-600 flex items-center justify-between">
            <span>Projected {horizon}w Rate</span>
            <span className="text-[10px] font-mono text-emerald-700">Multivariate</span>
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-700">
            PHP {finalForecastPrice.toFixed(2)}
            <span className="text-xs font-normal text-slate-600 font-sans ml-1">/kg</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-mono">
            <span className={finalForecastPrice >= currentPrice ? 'text-amber-700' : 'text-emerald-700'}>
              {finalForecastPrice >= currentPrice ? '+' : ''}
              {(((finalForecastPrice - currentPrice) / currentPrice) * 100).toFixed(1)}%
            </span>
            <span className="text-slate-500 text-[10px]">vs observed ₱{currentPrice.toFixed(2)}</span>
          </div>
        </div>

        {/* Metric 2: Fuel Freight Pass-Through Driver */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 backdrop-blur-sm shadow-sm space-y-1">
          <div className="text-[11px] text-slate-600 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Fuel className="w-3.5 h-3.5 text-amber-700" />
              Fuel Pass-Through
            </span>
            <span className="text-[10px] font-mono text-amber-700">r = {sensitivities.correlationFuel}</span>
          </div>
          <div className={`text-2xl font-bold font-mono ${
            estimationResult.driverSummary.netFuelEffectPhp > 0 ? 'text-amber-700' : 'text-emerald-700'
          }`}>
            {estimationResult.driverSummary.netFuelEffectPhp > 0 ? '+' : ''}
            PHP {estimationResult.driverSummary.netFuelEffectPhp.toFixed(2)}
            <span className="text-xs font-normal text-slate-600 font-sans ml-1">/kg</span>
          </div>
          <div className="text-[10px] text-slate-600 font-mono">
            Diesel: ₱{dieselPricePhp.toFixed(2)}/L (β = {sensitivities.fuelElasticityBeta})
          </div>
        </div>

        {/* Metric 3: Weather Disruption Driver */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 backdrop-blur-sm shadow-sm space-y-1">
          <div className="text-[11px] text-slate-600 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <CloudRain className="w-3.5 h-3.5 text-cyan-700" />
              Weather Disruption
            </span>
            <span className="text-[10px] font-mono text-cyan-700">r = {sensitivities.correlationRainfall}</span>
          </div>
          <div className={`text-2xl font-bold font-mono ${
            estimationResult.driverSummary.netWeatherEffectPhp > 0 ? 'text-cyan-700' : 'text-slate-600'
          }`}>
            {estimationResult.driverSummary.netWeatherEffectPhp > 0 ? '+' : ''}
            PHP {estimationResult.driverSummary.netWeatherEffectPhp.toFixed(2)}
            <span className="text-xs font-normal text-slate-600 font-sans ml-1">/kg</span>
          </div>
          <div className="text-[10px] text-slate-600 font-mono">
            {station.name.split(' ')[0]} ({typhoonSeverity})
          </div>
        </div>

        {/* Metric 4: Spike Risk Alert Status */}
        <div className={`rounded-2xl p-4 border backdrop-blur-sm space-y-1 ${
          spikeInfo.alert
            ? spikeInfo.severity === 'CRITICAL'
              ? 'bg-red-50 border-red-500/50 text-red-800'
              : 'bg-amber-50 border-amber-500/50 text-amber-900'
            : 'bg-emerald-50 border-emerald-500/30 text-emerald-800'
        }`}>
          <div className="text-[11px] flex items-center justify-between font-semibold">
            <span className="flex items-center gap-1.5">
              {spikeInfo.alert ? <AlertTriangle className="w-3.5 h-3.5 animate-pulse" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Spike Risk
            </span>
            <span className="font-mono text-xs">{spikeInfo.severity}</span>
          </div>
          <div className="text-xl font-bold font-mono">
            {spikeInfo.pctChange}%
          </div>
          <div className="text-[10px] text-slate-600 font-mono">
            F1 Confidence: {spikeInfo.f1Score || 0.90} (10% Rule)
          </div>
        </div>
      </div>

      {/* Main Grid: Interactive Multivariate Chart + Parameter Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left 3 Cols: Interactive Chart with Component Decomposition */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 backdrop-blur-sm space-y-4">
            {/* Chart Legend & Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-slate-800">
                  {commodity.name} Projection Curve
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                  {valuationMode === 'fvlcts' ? 'IAS 41 FVLCTS (Net)' : 'Spot Market Price (Gross)'}
                </span>
              </div>

              {pipelineData.forecasts && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-slate-600">R Model</span>
                  <select
                    value={rModel}
                    onChange={(event) => {
                      setRModel(event.target.value);
                      trackForecastActivity('model-switch', `Switched R forecast model to ${event.target.value}`, {
                        rModel: event.target.value
                      });
                    }}
                    aria-label="Select R forecast model"
                    className="rounded-lg border border-fuchsia-500/30 bg-white px-2 py-1.5 text-[11px] text-fuchsia-800 focus:outline-none focus:ring-2 focus:ring-fuchsia-500"
                  >
                    {R_MODEL_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Chart Legend Tags */}
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                <span className="flex items-center gap-1.5 text-cyan-700">
                  <span className="w-3 h-0.5 bg-cyan-400 rounded-full" /> Observed Historical
                </span>
                <span className="flex items-center gap-1.5 text-emerald-700">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-emerald-400" /> Multivariate Projection
                </span>
                <span className="flex items-center gap-1.5 text-slate-500">
                  <span className="w-3 h-0.5 border-t border-dotted border-slate-500" /> Unadjusted Baseline
                </span>
                <span className="flex items-center gap-1.5 text-emerald-500/60">
                  <span className="w-3 h-2 bg-emerald-500/20 border border-emerald-500/40 rounded" /> 95% CI
                </span>
                {rForecastRows.length > 0 && (
                  <span className="flex items-center gap-1.5 text-fuchsia-800">
                    <span className="w-3 h-0.5 bg-fuchsia-400 rounded-full" /> R {rModel} Forecast
                  </span>
                )}
              </div>
            </div>

            {/* Recharts Canvas */}
            <div className="h-[360px] w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={interactiveChartData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
                  <defs>
                    <linearGradient id="multiCiGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.03} />
                    </linearGradient>
                    <linearGradient id="rCiGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#d946ef" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#d946ef" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>

                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                  
                  <XAxis 
                    dataKey="period" 
                    stroke="var(--text-secondary)" 
                    tick={{ fill: 'var(--text-secondary)', fontSize: 11, fontFamily: 'monospace' }}
                    tickLine={{ stroke: 'var(--border-strong)' }}
                  />
                  
                  <YAxis 
                    domain={['auto', 'auto']} 
                    stroke="var(--text-secondary)" 
                    tick={{ fill: 'var(--text-secondary)', fontSize: 11, fontFamily: 'monospace' }}
                    tickLine={{ stroke: 'var(--border-strong)' }}
                    tickFormatter={(val) => `₱${val}`}
                  />

                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const data = payload[0].payload;
                      return (
                        <div className="bg-white border border-slate-300 rounded-xl p-3.5 shadow-xl backdrop-blur-md text-xs font-mono space-y-2 min-w-[220px]">
                          <div className="text-slate-600 font-semibold border-b border-slate-200 pb-1 flex justify-between">
                            <span>Period: {data.period}</span>
                            <span>{data.date}</span>
                          </div>
                          
                          {data.historical !== null && (
                            <div className="text-cyan-800 flex justify-between">
                              <span>Observed:</span>
                              <span className="font-bold">₱{Number(data.historical).toFixed(2)}/kg</span>
                            </div>
                          )}

                          {data.forecast !== null && data.isForecast && (
                            <div className="space-y-1">
                              <div className="text-emerald-700 flex justify-between font-bold">
                                <span>Multivariate Estimate:</span>
                                <span>₱{Number(data.forecast).toFixed(2)}/kg</span>
                              </div>
                              <div className="text-slate-600 flex justify-between text-[11px]">
                                <span>Base Trend (no shock):</span>
                                <span>₱{Number(data.baseline).toFixed(2)}/kg</span>
                              </div>
                              <div className="text-amber-700 flex justify-between text-[10px] pt-1 border-t border-slate-200">
                                <span>Fuel Pass-through:</span>
                                <span>{data.fuelDelta >= 0 ? '+' : ''}₱{data.fuelDelta}/kg</span>
                              </div>
                              <div className="text-cyan-700 flex justify-between text-[10px]">
                                <span>Weather & Typhoon:</span>
                                <span>{data.weatherDelta >= 0 ? '+' : ''}₱{data.weatherDelta}/kg</span>
                              </div>
                              <div className="text-emerald-800 flex justify-between text-[10px]">
                                <span>95% CI Range:</span>
                                <span>₱{data.lower95} – ₱{data.upper95}</span>
                              </div>
                            </div>
                          )}

                          {data.rForecast !== undefined && (
                            <div className="space-y-1 border-t border-slate-200 pt-2">
                              <div className="flex justify-between font-bold text-fuchsia-800">
                                <span>R {rModel} Forecast:</span>
                                <span>₱{Number(data.rForecast).toFixed(2)}/kg</span>
                              </div>
                              <div className="text-right text-[9px] text-slate-500">R week of {data.rWeekStart}</div>
                              {data.rLower95 !== null && data.rUpper95 !== null && (
                                <div className="flex justify-between text-[10px] text-fuchsia-800/80">
                                  <span>Approx. 95% bound:</span>
                                  <span>₱{Number(data.rLower95).toFixed(2)} – ₱{Number(data.rUpper95).toFixed(2)}</span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />

                  {/* 95% Confidence Interval Band */}
                  <Area
                    type="monotone"
                    dataKey="upper95"
                    stroke="transparent"
                    fill="url(#multiCiGradient)"
                    fillOpacity={1}
                  />
                  <Area
                    type="monotone"
                    dataKey="lower95"
                    stroke="transparent"
                    fill="var(--bg-surface-elevated)"
                    fillOpacity={1}
                  />

                  {rForecastRows.length > 0 && (
                    <>
                      <Area
                        type="monotone"
                        dataKey="rUpper95"
                        stroke="transparent"
                        fill="url(#rCiGradient)"
                        fillOpacity={1}
                      />
                      <Area
                        type="monotone"
                        dataKey="rLower95"
                        stroke="transparent"
                        fill="var(--bg-surface-elevated)"
                        fillOpacity={1}
                      />
                    </>
                  )}

                  {/* Baseline Projection Line (Without Exogenous Shocks) */}
                  <Line
                    type="monotone"
                    dataKey="baseline"
                    stroke="var(--text-muted)"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    dot={false}
                  />

                  {/* Historical Observed Line */}
                  <Line
                    type="monotone"
                    dataKey="historical"
                    stroke="#159bb0"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#0e7490', stroke: '#159bb0', strokeWidth: 1.5 }}
                    activeDot={{ r: 6, fill: '#0e7490', stroke: '#cffafe' }}
                  />

                  {/* Multivariate Forecast Line */}
                  <Line
                    type="monotone"
                    dataKey="forecast"
                    stroke="#10b981"
                    strokeWidth={3}
                    strokeDasharray="5 5"
                    dot={{ r: 4, fill: '#059669', stroke: '#34d399', strokeWidth: 2 }}
                    activeDot={{ r: 7, fill: '#10b981', stroke: '#ecfdf5' }}
                  />
                  {rForecastRows.length > 0 && (
                    <Line
                      type="monotone"
                      dataKey="rForecast"
                      name={`R ${rModel}`}
                      stroke="#a21caf"
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: '#a21caf', stroke: '#d946ef', strokeWidth: 1.5 }}
                      activeDot={{ r: 6, fill: '#a21caf', stroke: '#fae8ff' }}
                      connectNulls
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            {pipelineData.forecasts && (
              <p className="text-[10px] text-slate-500">
                {rForecastRows.length
                  ? `Showing R ${rModel} future rows for ${commodity.name}. Bounds use explicit CSV intervals when present; otherwise they are approximated as forecast ± 1.96 × R RMSE.`
                  : `No R ${rModel} forecast rows are available for ${commodity.name}; the exogenous stress projection remains active.`}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <section className="rounded-2xl border border-cyan-500/25 bg-white p-4 shadow-lg shadow-cyan-950/10" aria-label="Out-of-sample accuracy benchmark">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Out-of-Sample Accuracy Benchmark</h3>
                  <p className="mt-1 text-[10px] text-slate-600">{commodity.name} · Final Review (all weekly grid)</p>
                </div>
                <span className="text-[10px] text-slate-500">MASE &lt; 1 beats Naive</span>
              </div>
              <div className="h-60">
                {pipelineData.accuracy && accuracyBenchmarkData.some((row) => row.RMSE !== null || row.MASE !== null) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={accuracyBenchmarkData} margin={{ top: 8, right: 12, bottom: 4, left: 0 }} barGap={5}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                      <XAxis dataKey="model" tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} />
                      <YAxis
                        yAxisId="rmse"
                        tick={{ fill: 'var(--text-secondary)', fontSize: 9 }}
                        tickFormatter={(value) => Number(value).toFixed(0)}
                        label={{ value: 'RMSE (PHP/kg)', angle: -90, position: 'insideLeft', fill: 'var(--text-secondary)', fontSize: 9 }}
                      />
                      <YAxis
                        yAxisId="mase"
                        orientation="right"
                        domain={[0, 'auto']}
                        tick={{ fill: 'var(--text-warning)', fontSize: 9 }}
                      />
                      <Tooltip
                        contentStyle={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 10, color: 'var(--text-primary)', fontSize: 11 }}
                        formatter={(value, name) => [value === null ? '—' : Number(value).toFixed(2), name]}
                      />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                      <ReferenceLine
                        yAxisId="mase"
                        y={1}
                        stroke="var(--text-warning)"
                        strokeDasharray="5 4"
                        label={{ value: 'MASE = 1', fill: 'var(--text-warning)', fontSize: 9, position: 'insideTopRight' }}
                      />
                      <Bar yAxisId="rmse" dataKey="RMSE" name="RMSE" fill="#159bb0" radius={[3, 3, 0, 0]} />
                      <Bar yAxisId="mase" dataKey="MASE" name="MASE" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    Accuracy metrics are unavailable for this commodity.
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-amber-500/25 bg-white p-4 shadow-lg shadow-amber-950/10" aria-label="Price spike alert trade-off">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Price-Spike Alert Trade-Off</h3>
                  <p className="mt-1 text-[10px] text-slate-600">
                    {commodity.name} · {selectedRModelName || rModel} · Final Review
                  </p>
                </div>
                <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-1" aria-label="Spike threshold">
                  {[0.05, 0.1, 0.15].map((threshold) => (
                    <button
                      key={threshold}
                      type="button"
                      onClick={() => {
                        setSpikeThreshold(threshold);
                        trackForecastActivity('sensitivity-threshold', `Selected ${formatThreshold(threshold)} spike threshold`, {
                          spikeThreshold: threshold
                        });
                      }}
                      aria-pressed={spikeThreshold === threshold}
                      className={`rounded-md px-2.5 py-1 text-[10px] font-mono transition ${
                        spikeThreshold === threshold
                          ? 'bg-amber-400 text-slate-950 font-bold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {formatThreshold(threshold)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-60">
                {pipelineData.sensitivity && spikeSensitivityChartData.some((row) =>
                  row.Precision !== null || row.Recall !== null || row['F1-Score'] !== null
                ) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={spikeSensitivityChartData} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                      <XAxis dataKey="threshold" tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} />
                      <YAxis
                        domain={[0, 1]}
                        tick={{ fill: 'var(--text-secondary)', fontSize: 9 }}
                        tickFormatter={(value) => `${Math.round(Number(value) * 100)}%`}
                      />
                      <Tooltip
                        contentStyle={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 10, color: 'var(--text-primary)', fontSize: 11 }}
                        formatter={(value, name) => [value === null ? '—' : `${(Number(value) * 100).toFixed(1)}%`, name]}
                      />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                      <ReferenceLine x={formatThreshold(spikeThreshold)} stroke="var(--text-warning)" strokeDasharray="4 4" />
                      <Bar dataKey="Precision" fill="#159bb0" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Recall" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                      <Line
                        type="monotone"
                        dataKey="F1-Score"
                        stroke="#6d4ac4"
                        strokeWidth={2.5}
                        connectNulls
                        dot={{ r: 4, fill: '#6d4ac4' }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    Spike sensitivity metrics are unavailable for this commodity and model.
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Impact Decomposition & Attribution Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 backdrop-blur-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-700" />
                Exogenous Driver Attribution Decomposition Table
              </h3>
              <span className="text-[10px] font-mono text-slate-600">DOE Diesel & PAGASA Lag Integration</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 text-[10px]">
                    <th className="pb-2">Horizon</th>
                    <th className="pb-2">Base Autoregressive Price</th>
                    <th className="pb-2 text-amber-700">Fuel Freight Shift (7d)</th>
                    <th className="pb-2 text-cyan-700">Weather & Typhoon (14d)</th>
                    <th className="pb-2 font-bold text-emerald-700">Multivariate Price</th>
                    <th className="pb-2 text-right">Net IAS 41 FVLCTS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-600">
                  {estimationResult.componentAttribution.map((attr) => (
                    <tr key={attr.horizonWeek} className="hover:bg-slate-50 transition">
                      <td className="py-2.5 font-bold text-slate-800">W+{attr.horizonWeek}</td>
                      <td className="py-2.5 text-slate-600">₱{attr.basePrice.toFixed(2)}/kg</td>
                      <td className="py-2.5 text-amber-700">
                        {attr.fuelDeltaPhp >= 0 ? '+' : ''}₱{attr.fuelDeltaPhp.toFixed(2)}/kg
                      </td>
                      <td className="py-2.5 text-cyan-700">
                        {attr.weatherDeltaPhp >= 0 ? '+' : ''}₱{attr.weatherDeltaPhp.toFixed(2)}/kg
                      </td>
                      <td className="py-2.5 font-bold text-emerald-700">₱{attr.finalMultivariate.toFixed(2)}/kg</td>
                      <td className="py-2.5 text-right font-mono text-emerald-800">₱{attr.fvlcts.toFixed(2)}/kg</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <section id="r-pipeline-outputs" className="scroll-mt-24 bg-white border border-cyan-500/30 rounded-2xl p-5 space-y-4 shadow-lg shadow-cyan-950/20" aria-label="R Pipeline Outputs and Model Diagnostics">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-cyan-700" />
                  R Pipeline Outputs &amp; Model Diagnostics
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  R-computed forecasts, accuracy scores, spike thresholds, and residual diagnostics.
                </p>
                <p className="mt-1 text-[10px] text-amber-800/80">
                  Bundled R outputs are marked provisional proxy analyses; the 95% chart band uses R RMSE when interval bounds are not exported.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 self-start rounded-xl border border-cyan-400/50 bg-cyan-500/15 px-4 py-2.5 text-xs font-bold text-cyan-900 hover:bg-cyan-500/25 cursor-pointer">
                  <FileText className="w-4 h-4" />
                  Load R Pipeline CSV
                  <input
                    type="file"
                    accept=".csv"
                    multiple
                    onChange={handlePipelineFiles}
                    className="sr-only"
                    aria-label="Load R Pipeline CSV"
                  />
                </label>
                {loadedFileCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setHidePipelineBadges((hidden) => !hidden)}
                      aria-expanded={!hidePipelineBadges}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[10px] font-semibold text-slate-600 hover:border-slate-500 hover:text-slate-900"
                    >
                      {hidePipelineBadges ? `Show Files (${loadedFileCount})` : 'Hide Files'}
                    </button>
                    <button
                      type="button"
                      onClick={clearAllPipelineFiles}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[10px] font-semibold text-rose-700 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear All
                    </button>
                  </>
                )}
                {removedPipelineKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={reloadBundledPipelineFiles}
                    disabled={isReloadingBundled}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-500/20 disabled:cursor-wait disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3 w-3 ${isReloadingBundled ? 'animate-spin' : ''}`} />
                    {isReloadingBundled ? 'Reloading…' : 'Reset / Reload Bundled'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2" aria-live="polite">
              {!hidePipelineBadges && loadedPipelineFiles.map((file) => (
                <span key={file.key} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 py-1 pl-2.5 pr-1 text-[10px] font-mono text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" />
                  {file.filename} · {file.rowCount} rows
                  <button
                    type="button"
                    onClick={() => removePipelineFile(file.key)}
                    aria-label={`Remove ${file.filename}`}
                    title={`Remove ${file.filename}`}
                    className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-emerald-800/70 transition hover:bg-rose-500/20 hover:text-rose-800 focus:outline-none focus:ring-1 focus:ring-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {!hidePipelineBadges && customCsvFiles.map((file) => (
                <span key={file.id || file.hash} className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 py-1 pl-2.5 pr-1 text-[10px] font-mono text-cyan-800">
                  <CheckCircle2 className="h-3 w-3" />
                  {file.filename} · {file.rowCount} rows
                  <button
                    type="button"
                    onClick={() => {
                      setCustomCsvFiles((previous) => previous.filter((item) => item.hash !== file.hash));
                      onRemoveCustomDataset?.(file.hash);
                    }}
                    aria-label={`Remove ${file.filename}`}
                    className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-cyan-800/70 hover:bg-rose-500/20 hover:text-rose-800"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {hidePipelineBadges && loadedFileCount > 0 && (
                <span className="text-[11px] text-slate-500">
                  {loadedFileCount} CSV badges hidden; loaded analytics remain available.
                </span>
              )}
              {!hidePipelineBadges && loadedFileCount === 0 && (
                <span className="text-[11px] text-slate-500">
                  {removedPipelineKeys.length > 0
                    ? 'CSV datasets cleared. Reload bundled files to restore defaults.'
                    : 'Bundled R CSVs load automatically when available.'}
                </span>
              )}
            </div>

            {pipelineError && (
              <p role="alert" className="rounded-lg border border-red-500/30 bg-red-50 p-2 text-xs text-red-700">
                {pipelineError}
              </p>
            )}

            <div className="grid gap-4 xl:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900">Interactive Spike Sensitivity</h3>
                </div>
                <p className="text-[10px] text-slate-500">
                  {commodity.name} · {selectedRModelName || rModel} · R held-out sensitivity results
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: 'Precision', metric: 'precision', color: 'text-cyan-800' },
                    { label: 'Recall', metric: 'recall', color: 'text-amber-800' },
                    { label: 'F1-Score', metric: 'f1', color: 'text-emerald-800' }
                  ].map((metric) => (
                    <div key={metric.label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="text-[10px] text-slate-600">{metric.label}</div>
                      <div className={`mt-1 font-bold font-mono ${formatSensitivityMetric(selectedSensitivityRecord, metric.metric).startsWith('N/A') ? 'text-[11px] leading-4' : 'text-lg'} ${metric.color}`}>
                        {formatSensitivityMetric(selectedSensitivityRecord, metric.metric)}
                      </div>
                    </div>
                  ))}
                </div>
                {selectedSensitivityRecord && (
                  <p className="text-[10px] font-mono text-slate-500">
                    TP {formatSensitivityCount(selectedSensitivityRecord, 'true_positives')} ·
                    {' '}FP {formatSensitivityCount(selectedSensitivityRecord, 'false_positives')} ·
                    {' '}FN {formatSensitivityCount(selectedSensitivityRecord, 'false_negatives')}
                    {getSensitivityCount(selectedSensitivityRecord, 'true_positives') === 0 &&
                      getSensitivityCount(selectedSensitivityRecord, 'false_positives') === 0
                      ? ' · 0 alerts'
                      : ''}
                  </p>
                )}
                {!selectedSensitivityRecord && (
                  <p className="text-[10px] text-slate-500">
                    No matching sensitivity row for this commodity, model, and threshold.
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">Model Accuracy &amp; Diagnostics</h3>
                  <p className="mt-1 text-[10px] text-slate-500">
                    {commodity.name} · {selectedRModelName || rModel} · Final Review (all weekly grid)
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {accuracyMetricCards.map(({ metric, value, width }) => {
                    const isStrongMase = metric === 'MASE' && value !== null && value < 1;
                    const color = isStrongMase ? 'bg-emerald-400' : 'bg-cyan-400';
                    return (
                      <div key={metric} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-600">
                          <span>{metric}</span>
                          {isStrongMase && <span className="text-emerald-800">MASE &lt; 1</span>}
                        </div>
                        <div className={`mt-1 font-mono text-sm font-bold ${isStrongMase ? 'text-emerald-800' : 'text-slate-900'}`}>
                          {value === null ? '—' : `${value.toFixed(2)}${metric === 'MAPE' ? '%' : ''}`}
                        </div>
                        <div className="mt-2 h-1 rounded-full bg-slate-100">
                          <div className={`h-1 rounded-full ${color}`} style={{ width: `${width}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedDiagnosticRecords.length > 0 ? selectedDiagnosticRecords.map((record) => {
                    const passed = record.white_noise_residuals_p05 === 'TRUE';
                    return (
                      <span
                        key={`${record.model}-${record.feature_mode}`}
                        className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                          passed
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800'
                            : 'border-rose-500/30 bg-rose-500/10 text-rose-700'
                        }`}
                      >
                        {record.feature_mode}: {passed ? 'PASS' : 'FAIL'}
                      </span>
                    );
                  }) : (
                    <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-[10px] text-slate-600">
                      No matching residual diagnostic
                    </span>
                  )}
                </div>
                {!selectedAccuracyRecord && (
                  <p className="text-[10px] text-slate-500">No matching R accuracy row is available.</p>
                )}
              </div>
            </div>

            {(Object.keys(PIPELINE_TABLES).some((key) => pipelineData[key]) || customCsvFiles.length > 0) && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setShowRawCsvTables((shown) => !shown)}
                  aria-expanded={showRawCsvTables}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 transition hover:border-cyan-500/40 hover:text-cyan-800"
                >
                  {showRawCsvTables ? 'Hide Raw CSV Tables' : 'Show Raw CSV Tables'}
                </button>
                {showRawCsvTables && (
                  <div className="space-y-5">
                    {pipelineData.forecasts && (
                      <PipelineTable
                        title={PIPELINE_TABLES.forecasts.title}
                        rows={pipelineData.forecasts.records}
                        columns={PIPELINE_TABLES.forecasts.columns}
                      />
                    )}
                    {pipelineData.accuracy && (
                      <PipelineTable
                        title={PIPELINE_TABLES.accuracy.title}
                        rows={pipelineData.accuracy.accuracyRows}
                        columns={PIPELINE_TABLES.accuracy.columns}
                      />
                    )}
                    {pipelineData.sensitivity && (
                      <PipelineTable
                        title={PIPELINE_TABLES.sensitivity.title}
                        rows={pipelineData.sensitivity.records}
                        columns={PIPELINE_TABLES.sensitivity.columns}
                      />
                    )}
                    {pipelineData.diagnostics && (
                      <PipelineTable
                        title={PIPELINE_TABLES.diagnostics.title}
                        rows={pipelineData.diagnostics.records}
                        columns={PIPELINE_TABLES.diagnostics.columns}
                      />
                    )}
                    {customCsvFiles.map((file) => (
                      <PipelineTable
                        key={file.id || file.hash}
                        id={`custom-csv-${file.hash}`}
                        title={`${file.filename} · Custom CSV`}
                        rows={file.records}
                        columns={file.headers.slice(0, 12).map((header) => ({ key: header, label: header }))}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right 1 Col: Interactive Multivariate Controls Sandbox */}
        <div className="space-y-4">
          <div id="exogenous-simulator" className={`bg-white border border-slate-200 rounded-2xl p-5 backdrop-blur-sm space-y-5 ${defenseTourStep === 2 ? 'ring-2 ring-emerald-600 ring-offset-2 ring-offset-white' : ''}`}>
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-emerald-700" />
                Exogenous Simulator
              </h3>
              <button
                onClick={resetExogenousDefaults}
                className="text-[11px] text-slate-600 hover:text-slate-800 flex items-center gap-1 transition cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Reset
              </button>
            </div>

            {/* Control 1: Forecast Horizon Slider */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600">Forecast Horizon ($h$)</span>
                <span className="font-mono font-bold text-emerald-700">{horizon} Weeks</span>
              </div>
              <input
                type="range"
                min="1"
                max="12"
                step="1"
                value={horizon}
                onChange={(e) => {
                  const value = parseInt(e.target.value, 10);
                  setHorizon(value);
                  queueStressActivity(`Adjusted forecast horizon to ${value} weeks`, { horizon: value });
                }}
                className="w-full accent-emerald-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                <span>1w (Spot)</span>
                <span>4w (Monthly)</span>
                <span>12w (Quarterly)</span>
              </div>
            </div>

            {/* Control 2: Fuel / Diesel Pump Price Slider */}
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600 flex items-center gap-1">
                  <Fuel className="w-3.5 h-3.5 text-amber-700" />
                  DOE Pampanga Diesel Rate (RON 91 Gasoline / Diesel Regressor)
                </span>
                <span className="font-mono font-bold text-amber-700">
                  PHP {dieselPricePhp.toFixed(2)}/L
                </span>
              </div>
              <input
                type="range"
                min={Math.min(50, dieselPricePhp, dieselBaseline)}
                max={Math.max(85, dieselPricePhp, dieselBaseline)}
                step="0.50"
                value={dieselPricePhp}
                onChange={(e) => {
                  const value = parseFloat(e.target.value);
                  setDieselPricePhp(value);
                  queueStressActivity(`Simulated Pampanga diesel at ₱${value.toFixed(2)}/L`, { dieselPricePhp: value });
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
              {/* Quick Presets */}
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  onClick={() => {
                    setDieselPricePhp(dieselBaseline);
                    trackForecastActivity('stress-simulation', `Reset diesel to baseline ₱${dieselBaseline.toFixed(2)}/L`, { dieselPricePhp: dieselBaseline });
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-white border border-slate-200 text-slate-600 hover:text-slate-800"
                >
                  Base ₱{dieselBaseline.toFixed(2)}
                </button>
                <button
                  onClick={() => {
                    setDieselPricePhp(75.00);
                    trackForecastActivity('stress-simulation', 'Applied diesel price shock at ₱75.00/L', { dieselPricePhp: 75.00 });
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 border border-amber-500/30 text-amber-800 hover:bg-amber-500/20"
                >
                  +Shock ₱75
                </button>
                <button
                  onClick={() => {
                    setDieselPricePhp(58.00);
                    trackForecastActivity('stress-simulation', 'Applied diesel relief at ₱58.00/L', { dieselPricePhp: 58.00 });
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 hover:bg-emerald-500/20"
                >
                  -Relief ₱58
                </button>
              </div>
            </div>

            {/* Control 3: Weather Station Selector */}
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-cyan-700" />
                  Regional PAGASA Station
                </span>
                <span className="font-mono text-[11px] text-cyan-800">
                  {station.annualRainfallMm} mm/yr
                </span>
              </div>
              <select
                value={weatherStationId}
                onChange={(e) => {
                  setWeatherStationId(e.target.value);
                  trackForecastActivity('stress-simulation', `Selected PAGASA station ${e.target.options[e.target.selectedIndex].text}`, {
                    weatherStationId: e.target.value
                  });
                }}
                className="w-full bg-white border border-slate-300 text-slate-800 text-xs rounded-xl px-3 py-2 font-medium"
              >
                {WEATHER_STATIONS.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} ({st.annualRainfallMm} mm)
                  </option>
                ))}
              </select>
            </div>

            {/* Control 4: Rainfall Anomaly Slider */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600 flex items-center gap-1">
                  <CloudRain className="w-3.5 h-3.5 text-cyan-700" />
                  Monsoon Anomaly
                </span>
                <span className={`font-mono font-bold ${
                  rainfallAnomalyMm > 0 ? 'text-cyan-700' : rainfallAnomalyMm < 0 ? 'text-amber-700' : 'text-slate-600'
                }`}>
                  {rainfallAnomalyMm > 0 ? '+' : ''}{rainfallAnomalyMm} mm
                </span>
              </div>
              <input
                type="range"
                min="-100"
                max="250"
                step="25"
                value={rainfallAnomalyMm}
                onChange={(e) => {
                  const value = parseInt(e.target.value, 10);
                  setRainfallAnomalyMm(value);
                  queueStressActivity(`Simulated rainfall anomaly at ${value > 0 ? '+' : ''}${value} mm`, { rainfallAnomalyMm: value });
                }}
                className="w-full accent-cyan-500 cursor-pointer"
              />
            </div>

            {/* Control 5: Typhoon Warning Severity Toggle */}
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="text-xs text-slate-600 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Wind className="w-3.5 h-3.5 text-red-700" />
                  Typhoon Warning Level
                </span>
                <span className="font-mono text-[10px] text-red-700">
                  +₱{sensitivities.typhoonSpikeFlatPhp}/kg cap
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-xs font-mono">
                {[
                  { id: 'NORMAL', label: 'Normal' },
                  { id: 'WARNING', label: 'Signal 1-2' },
                  { id: 'SEVERE', label: 'Signal 3+' }
                ].map((lvl) => (
                  <button
                    key={lvl.id}
                    onClick={() => {
                      setTyphoonSeverity(lvl.id);
                      trackForecastActivity('stress-simulation', `Set typhoon warning to ${lvl.label}`, { typhoonSeverity: lvl.id });
                    }}
                    className={`py-1.5 px-2 rounded-lg border text-center transition cursor-pointer font-medium text-[11px] ${
                      typhoonSeverity === lvl.id
                        ? lvl.id === 'SEVERE'
                          ? 'bg-red-500/20 border-red-500/50 text-red-700 font-bold'
                          : lvl.id === 'WARNING'
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-800 font-bold'
                          : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-800 font-bold'
                        : 'bg-white border-slate-200 text-slate-600 hover:text-slate-800'
                    }`}
                  >
                    {lvl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Correlation Coefficients Card */}
            <div className="p-3 bg-white rounded-xl border border-slate-200 text-[11px] font-mono space-y-1.5">
              <div className="text-slate-600 text-[10px] uppercase font-semibold flex justify-between">
                <span>Correlation & Beta Statistics</span>
                <span className="text-emerald-700">R² ≈ {estimationResult.correlationIndicators.rSquaredEstimate}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Fuel Elasticity (β):</span>
                <span className="text-amber-700 font-bold">{sensitivities.fuelElasticityBeta} (r = {sensitivities.correlationFuel})</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Rain Elasticity (β):</span>
                <span className="text-cyan-700 font-bold">{sensitivities.rainfallElasticityBeta} (r = {sensitivities.correlationRainfall})</span>
              </div>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
