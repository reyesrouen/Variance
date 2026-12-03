import React, { useEffect, useState } from 'react';
import Navbar from './components/Navbar';
import DashboardView from './components/DashboardView';
import ForecastingView from './components/ForecastingView';
import ProvenanceLedgerView from './components/ProvenanceLedgerView';
import AuditLogView from './components/AuditLogView';
import DatasetExplorerModal from './components/DatasetExplorerModal';
import UsageHistoryPanel from './components/UsageHistoryPanel';
import { COMMODITIES_METADATA, PAMPANGA_DIESEL_BASELINE_PHP } from './data/commoditiesData';
import { INITIAL_BATCHES } from './data/provenanceBatches';
import { sha256Sync, verifyBatchIntegrity } from './utils/cryptoSimulator';
import { testImpairmentAndNRV } from './utils/ias41Valuation';
import { ShieldCheck, Database, GitCommit, Info } from 'lucide-react';

const USAGE_HISTORY_STORAGE_KEY = 'variance:usage-history:v1';
const CUSTOM_DATASET_STORAGE_PREFIX = 'variance:custom-csv:';

export default function App() {
  const [initialUsageHistory] = useState(() => {
    try {
      const saved = window.localStorage.getItem(USAGE_HISTORY_STORAGE_KEY);
      if (!saved) return { entries: [], error: '' };
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new Error('Stored activity history is not a list.');
      return { entries: parsed, error: '' };
    } catch (error) {
      return {
        entries: [],
        error: `Unable to read usage history: ${error instanceof Error ? error.message : String(error)}`
      };
    }
  });
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedCommodityId, setSelectedCommodityId] = useState('onions_red');
  const [marketPrices, setMarketPrices] = useState(() => Object.fromEntries(
    COMMODITIES_METADATA.map((commodity) => [commodity.id, commodity.currentPrice])
  ));
  const [dieselBaseline, setDieselBaseline] = useState(PAMPANGA_DIESEL_BASELINE_PHP);
  const [usageHistory, setUsageHistory] = useState(initialUsageHistory.entries);
  const [usageStorageError, setUsageStorageError] = useState(initialUsageHistory.error);
  const [usageHistoryOpen, setUsageHistoryOpen] = useState(false);
  const [datasetExplorerOpen, setDatasetExplorerOpen] = useState(false);
  const [datasetSearchQuery, setDatasetSearchQuery] = useState('');
  const [customDatasets, setCustomDatasets] = useState([]);
  const [focusedPipelineKey, setFocusedPipelineKey] = useState(null);
  const [focusedCustomHash, setFocusedCustomHash] = useState(null);
  const [forecastRestoreState, setForecastRestoreState] = useState(null);
  const [batches, setBatches] = useState(INITIAL_BATCHES);
  const [circuitBreakerStatus, setCircuitBreakerStatus] = useState('OPERATIONAL'); // 'OPERATIONAL' | 'HALTED' | 'WARNING'
  const [tamperedInfo, setTamperedInfo] = useState(null);
  const [defenseTourOpen, setDefenseTourOpen] = useState(false);
  const [defenseTourStep, setDefenseTourStep] = useState(0);

  useEffect(() => {
    try {
      window.localStorage.setItem(USAGE_HISTORY_STORAGE_KEY, JSON.stringify(usageHistory));
    } catch (error) {
      setUsageStorageError(`Unable to save usage history: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [usageHistory]);

  useEffect(() => {
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setDatasetExplorerOpen(true);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const trackActivity = (action, summary, tag, snapshot = {}) => {
    const timestamp = new Date().toISOString();
    const state = {
      activeTab,
      selectedCommodityId,
      marketPrices,
      dieselBaseline,
      ...snapshot
    };
    const digestPayload = { timestamp, action, summary, tag, state };
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...digestPayload,
      digest: sha256Sync(JSON.stringify(digestPayload))
    };
    setUsageHistory((previous) => [entry, ...previous].slice(0, 50));
  };

  const handleSelectDataset = (dataset) => {
    setActiveTab('forecasting');
    setDatasetExplorerOpen(false);
    if (dataset.type === 'bundled') {
      setFocusedPipelineKey(dataset.key);
      trackActivity('dataset-load', `Opened ${dataset.filename} in R Pipeline`, dataset.filename, {
        activeTab: 'forecasting',
        dataset: { type: 'bundled', key: dataset.key, filename: dataset.filename }
      });
      return;
    }

    setFocusedCustomHash(dataset.hash);
    trackActivity('csv-load', `Loaded ${dataset.filename} into R Pipeline`, dataset.filename, {
      activeTab: 'forecasting',
      dataset: {
        type: 'custom',
        hash: dataset.hash,
        filename: dataset.filename,
        url: dataset.url || ''
      }
    });
  };

  const handleAddCustomDataset = (input) => {
    const hash = sha256Sync(input.text);
    const dataset = {
      ...input,
      id: `custom-${hash.slice(0, 12)}`,
      type: 'custom',
      hash
    };
    setCustomDatasets((previous) => [dataset, ...previous.filter((item) => item.hash !== hash)]);
    try {
      window.localStorage.setItem(`${CUSTOM_DATASET_STORAGE_PREFIX}${hash}`, input.text);
      setUsageStorageError('');
      setUsageStorageError('');
    } catch (error) {
      setUsageStorageError(`CSV loaded for this session but could not be saved for later restore: ${error instanceof Error ? error.message : String(error)}`);
    }
    handleSelectDataset(dataset);
  };

  const handleRemoveCustomDataset = (hash) => {
    setCustomDatasets((previous) => previous.filter((dataset) => dataset.hash !== hash));
    setFocusedCustomHash((current) => current === hash ? null : current);
  };

  const restoreUsageEntry = (entry) => {
    const snapshot = entry.state || {};
    if (snapshot.activeTab) setActiveTab(snapshot.activeTab);
    if (snapshot.selectedCommodityId) setSelectedCommodityId(snapshot.selectedCommodityId);
    if (snapshot.marketPrices) setMarketPrices(snapshot.marketPrices);
    if (Number.isFinite(snapshot.dieselBaseline)) setDieselBaseline(snapshot.dieselBaseline);
    if (snapshot.forecast) {
      setForecastRestoreState({ ...snapshot.forecast, restoreId: `${entry.id}-${Date.now()}` });
      setActiveTab('forecasting');
    }
    if (snapshot.dataset?.type === 'bundled') {
      setFocusedPipelineKey(snapshot.dataset.key);
      setActiveTab('forecasting');
    } else if (snapshot.dataset?.type === 'custom') {
      try {
        const text = window.localStorage.getItem(`${CUSTOM_DATASET_STORAGE_PREFIX}${snapshot.dataset.hash}`);
        if (!text) throw new Error('The saved custom CSV is no longer available.');
        const dataset = {
          id: `restore-${entry.id}`,
          filename: snapshot.dataset.filename,
          text,
          hash: snapshot.dataset.hash,
          url: snapshot.dataset.url || '',
          source: 'restore',
          type: 'custom'
        };
        setCustomDatasets((previous) => [dataset, ...previous.filter((item) => item.hash !== dataset.hash)]);
        setFocusedCustomHash(dataset.hash);
        setActiveTab('forecasting');
      } catch (error) {
        setUsageStorageError(`Unable to restore custom CSV: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (snapshot.query) {
      setDatasetSearchQuery(snapshot.query);
      setDatasetExplorerOpen(true);
    }
    setUsageHistoryOpen(false);
  };

  const handleSpotPriceUpdate = (commodityId, price) => {
    const nextPrices = { ...marketPrices, [commodityId]: price };
    setMarketPrices(nextPrices);
    const commodity = COMMODITIES_METADATA.find((item) => item.id === commodityId);
    trackActivity('spot-price-update', `Updated ${commodity?.name || commodityId} spot price to ₱${price.toFixed(2)}/kg`, commodity?.name || commodityId, {
      selectedCommodityId: commodityId,
      marketPrices: nextPrices,
      activeTab: 'dashboard'
    });
  };

  const handleDieselBaselineUpdate = (price) => {
    setDieselBaseline(price);
    trackActivity('diesel-price-update', `Updated Pampanga diesel baseline to ₱${price.toFixed(2)}/L`, 'Pampanga diesel', {
      dieselBaseline: price,
      activeTab: 'dashboard'
    });
  };

  // Toggle Tamper State for a Batch (Directly simulates demo_security_halt.R)
  const handleTamperToggle = (batchId) => {
    setBatches((prevBatches) => {
      const updated = prevBatches.map((batch) => {
        if (batch.id !== batchId) return batch;

        const isCurrentlyTampered = batch.tampered;

        if (!isCurrentlyTampered) {
          // Mutate payload: increase price or change temperature (e.g. 180.0 -> 999.0 as in demo_security_halt.R)
          const tamperedPrice = batch.commodity.toLowerCase().includes('onion') ? 999.0 : 350.0;
          const tamperedPayload = {
            id: batch.id,
            commodity: batch.commodity,
            price_php_kg: tamperedPrice, // Mutated!
            quantity_kg: batch.quantityKg
          };

          // Run Verification Gate
          const gateResult = verifyBatchIntegrity(
            tamperedPayload, 
            batch.manifestHash, 
            batch.signatureEcdsa, 
            batch.publicKey
          );

          setCircuitBreakerStatus('HALTED');
          setTamperedInfo({
            batchId: batch.id,
            expectedHash: batch.manifestHash,
            computedHash: gateResult.computedHash,
            error: gateResult.error
          });

          return {
            ...batch,
            tampered: true,
            status: 'flagged',
            unitPricePhp: tamperedPrice,
            originalUnitPricePhp: batch.unitPricePhp,
            tamperedField: 'unitPricePhp',
            originalValue: `PHP ${batch.unitPricePhp}/kg`,
            tamperedValue: `PHP ${tamperedPrice}/kg (TAMPERED)`
          };
        } else {
          // Restore Authentic Payload
          const restoredPrice = batch.originalUnitPricePhp ?? batch.unitPricePhp;

          // Clear circuit breaker halt if no other batch is tampered
          setCircuitBreakerStatus('OPERATIONAL');
          setTamperedInfo(null);

          return {
            ...batch,
            tampered: false,
            status: 'verified',
            unitPricePhp: restoredPrice,
            originalUnitPricePhp: null,
            tamperedField: null,
            originalValue: null,
            tamperedValue: null
          };
        }
      });

      return updated;
    });
  };

  const handleColdChainToggle = (batchId) => {
    setBatches((previousBatches) => previousBatches.map((batch) => {
      if (batch.id !== batchId) return batch;
      if (batch.coldChainBreach) {
        return {
          ...batch,
          coldChainBreach: false,
          currentTemperatureC: batch.preBreachTemperatureC ?? batch.currentTemperatureC,
          totalCarryingValuePhp: batch.preBreachCarryingValuePhp ?? batch.totalCarryingValuePhp,
          preBreachTemperatureC: null,
          preBreachCarryingValuePhp: null,
          ias2Impairment: null
        };
      }

      const carryingCostPerKg = batch.harvestFvlctsPerKg ?? batch.fvlctsPerKg;
      const impairment = testImpairmentAndNRV({
        carryingCostPerKg,
        currentMarketPricePerKg: batch.originalUnitPricePhp ?? batch.unitPricePhp,
        coldChainBreach: true,
        commodityId: batch.commodity.toLowerCase().includes('tomato') ? 'tomatoes' : 'onions_red',
        quantityKg: batch.quantityKg
      });

      return {
        ...batch,
        coldChainBreach: true,
        preBreachTemperatureC: batch.currentTemperatureC,
        preBreachCarryingValuePhp: batch.totalCarryingValuePhp,
        currentTemperatureC: 7.2,
        harvestFvlctsPerKg: carryingCostPerKg,
        totalCarryingValuePhp: impairment.totalCarryingAmountPhp,
        ias2Impairment: impairment
      };
    }));
  };

  const defenseSteps = [
    { title: 'Exogenous Forecast Simulator', tab: 'forecasting' },
    { title: 'IAS 41 vs. IAS 2 Accounting Split', tab: 'provenance' },
    { title: 'Live Tamper Circuit Breaker', tab: 'provenance' },
    { title: 'R Audit Manifest Verification', tab: 'audit' }
  ];

  const goToDefenseStep = (step) => {
    const boundedStep = Math.max(0, Math.min(defenseSteps.length - 1, step));
    setDefenseTourStep(boundedStep + 1);
    setActiveTab(defenseSteps[boundedStep].tab);
  };

  const closeDefenseTour = () => {
    setDefenseTourOpen(false);
    setDefenseTourStep(0);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Top Sticky Navigation */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        circuitBreakerStatus={circuitBreakerStatus}
        onOpenDatasetExplorer={() => setDatasetExplorerOpen(true)}
        onOpenUsageHistory={() => setUsageHistoryOpen(true)}
        usageCount={usageHistory.length}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeTab === 'dashboard' && (
          <DashboardView
            onSelectCommodity={(id) => setSelectedCommodityId(id)}
            batches={batches}
            circuitBreakerStatus={circuitBreakerStatus}
            onNavigate={(tab) => setActiveTab(tab)}
            marketPrices={marketPrices}
            dieselBaseline={dieselBaseline}
            onUpdateSpotPrice={handleSpotPriceUpdate}
            onUpdateDieselBaseline={handleDieselBaselineUpdate}
            onTrackActivity={trackActivity}
          />
        )}

        {activeTab === 'forecasting' && (
          <ForecastingView
            selectedCommodityId={selectedCommodityId}
            onSelectCommodity={(id) => setSelectedCommodityId(id)}
            defenseTourStep={defenseTourStep}
            marketPrices={marketPrices}
            dieselBaseline={dieselBaseline}
            onTrackActivity={trackActivity}
            customDatasets={customDatasets}
            onRegisterCustomDataset={handleAddCustomDataset}
            onRemoveCustomDataset={handleRemoveCustomDataset}
            focusedCustomHash={focusedCustomHash}
            onCustomFocusConsumed={() => setFocusedCustomHash(null)}
            focusedPipelineKey={focusedPipelineKey}
            onPipelineFocusConsumed={() => setFocusedPipelineKey(null)}
            restoreState={forecastRestoreState}
          />
        )}

        {activeTab === 'provenance' && (
          <ProvenanceLedgerView
            batches={batches}
            onTamperToggle={handleTamperToggle}
            onColdChainToggle={handleColdChainToggle}
            circuitBreakerStatus={circuitBreakerStatus}
            tamperedInfo={tamperedInfo}
            defenseTourStep={defenseTourStep}
          />
        )}

        {activeTab === 'audit' && (
          <AuditLogView circuitBreakerStatus={circuitBreakerStatus} defenseTourStep={defenseTourStep} />
        )}
      </main>

      <DatasetExplorerModal
        isOpen={datasetExplorerOpen}
        customDatasets={customDatasets}
        query={datasetSearchQuery}
        onQueryChange={setDatasetSearchQuery}
        onClose={() => setDatasetExplorerOpen(false)}
        onSelectDataset={handleSelectDataset}
        onAddCustomDataset={handleAddCustomDataset}
        onSearch={(query) => {
          setDatasetSearchQuery(query);
          trackActivity('dataset-search', `Searched datasets for “${query || 'all'}”`, 'Dataset Explorer', {
            query,
            activeTab
          });
        }}
      />
      <UsageHistoryPanel
        entries={usageHistory}
        isOpen={usageHistoryOpen}
        onToggle={() => setUsageHistoryOpen((open) => !open)}
        onClear={() => setUsageHistory([])}
        onRestore={restoreUsageEntry}
      />
      {usageStorageError && (
        <div role="alert" className="fixed bottom-20 left-5 z-40 max-w-sm rounded-lg border border-amber-500/30 bg-slate-900 px-3 py-2 text-[10px] text-amber-200 shadow-lg">
          {usageStorageError}
        </div>
      )}

      <div className="fixed bottom-5 right-5 z-40">
        {defenseTourOpen && (
          <div className="mb-3 w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border border-emerald-500/40 bg-slate-900/95 p-4 shadow-2xl shadow-black/40 backdrop-blur-md">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-emerald-300">Defense Walkthrough</h2>
                <p className="text-[11px] text-slate-400 mt-1">Step {defenseTourStep || 1} of {defenseSteps.length}: {defenseSteps[(defenseTourStep || 1) - 1].title}</p>
              </div>
              <button onClick={closeDefenseTour} aria-label="Close defense walkthrough" className="text-slate-400 hover:text-white">×</button>
            </div>
            <ol className="mt-3 space-y-1.5">
              {defenseSteps.map((step, index) => (
                <li key={step.title}>
                  <button
                    onClick={() => goToDefenseStep(index)}
                    className={`w-full text-left text-xs rounded-lg px-2.5 py-2 ${defenseTourStep === index + 1 ? 'bg-emerald-500/15 text-emerald-200' : 'text-slate-400 hover:bg-slate-800'}`}
                  >
                    {index + 1}. {step.title}
                  </button>
                </li>
              ))}
            </ol>
            <div className="flex justify-between mt-3">
              <button onClick={() => goToDefenseStep((defenseTourStep || 1) - 2)} disabled={(defenseTourStep || 1) <= 1} className="text-xs text-slate-300 disabled:text-slate-600">Previous</button>
              <button
                onClick={() => {
                  if (defenseTourStep >= defenseSteps.length) {
                    closeDefenseTour();
                  } else {
                    goToDefenseStep(defenseTourStep || 0);
                  }
                }}
                className="text-xs font-semibold text-emerald-300 hover:text-emerald-200"
              >
                {defenseTourStep >= defenseSteps.length ? 'Finish' : 'Next step'}
              </button>
            </div>
          </div>
        )}
        <button
          onClick={() => {
            if (!defenseTourOpen) {
              setDefenseTourOpen(true);
              goToDefenseStep(0);
            } else {
              closeDefenseTour();
            }
          }}
          className="ml-auto flex items-center gap-2 rounded-full border border-emerald-500/40 bg-slate-900/90 px-4 py-2.5 text-xs font-semibold text-emerald-200 shadow-lg shadow-black/30 hover:bg-slate-800"
        >
          <Info className="w-4 h-4" />
          Defense Walkthrough
        </button>
      </div>

      {/* Footer with Capstone Research Disclaimers & Integrity Notes */}
      <footer className="border-t border-slate-900 bg-slate-950/80 py-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span className="font-semibold text-slate-300">AgriTrace Capstone Framework</span>
              <span>•</span>
              <span>Tamper-Evident Agricultural Price Forecasting in Region III (Pampanga)</span>
            </div>

            <div className="flex items-center gap-4 text-[11px] font-mono">
              <span className="flex items-center gap-1 text-slate-400">
                <Database className="w-3.5 h-3.5 text-slate-500" />
                Pampanga & NCR Datasets
              </span>
              <span className="flex items-center gap-1 text-slate-400">
                <GitCommit className="w-3.5 h-3.5 text-slate-500" />
                NIST P-256 / SHA-256 Gate
              </span>
            </div>
          </div>

          {/* Explicit Capstone Section E Disclaimer */}
          <div className="p-2.5 rounded-xl bg-slate-900/50 border border-slate-800/80 text-[11px] text-slate-400 flex items-start gap-2">
            <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              <strong>Methodological & Integrity Safeguard Note:</strong> An integrity check confirms cryptographic non-tampering and authorized manifest signing; it does not visually imply economic correctness, guaranteed forecast accuracy, or policy efficacy. Evaluated models separate data provenance guarantees from forecast errors.
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
