import React, { useEffect, useRef, useState } from 'react';
import Navbar from './components/Navbar';
import DashboardView from './components/DashboardView';
import ForecastingView from './components/ForecastingView';
import ProvenanceLedgerView from './components/ProvenanceLedgerView';
import AuditLogView from './components/AuditLogView';
import DatasetExplorerModal from './components/DatasetExplorerModal';
import UsageHistoryPanel from './components/UsageHistoryPanel';
import OverviewDashboard, { SettingsView } from './components/OverviewDashboard';
import { COMMODITIES_METADATA, PAMPANGA_DIESEL_BASELINE_PHP } from './data/commoditiesData';
import { INITIAL_BATCHES } from './data/provenanceBatches';
import { sha256Sync, verifyBatchIntegrity } from './utils/cryptoSimulator';
import { testImpairmentAndNRV } from './utils/ias41Valuation';
import { ShieldCheck, Database, GitCommit, Info, UserRound } from 'lucide-react';

const USAGE_HISTORY_STORAGE_KEY = 'variance:usage-history:v1';
const CUSTOM_DATASET_STORAGE_PREFIX = 'variance:custom-csv:';
const THEME_STORAGE_KEY = 'agritrace-theme';
const DEFENSE_STEPS = [
  { title: 'Historical Market Overview', tab: 'dashboard', targetId: 'forecast-overview' },
  { title: 'Exogenous Forecast Simulator', tab: 'forecasting', targetId: 'exogenous-simulator' },
  { title: 'IAS 41 / IAS 2 Ledger & Tamper Check', tab: 'provenance', targetId: 'live-tamper-control' },
  { title: 'Audit Manifest Verification', tab: 'audit', targetId: 'audit-manifest-verification' }
];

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
  const [theme, setTheme] = useState(() => {
    try {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch (error) {
      console.error(`Unable to read the saved theme: ${error instanceof Error ? error.message : String(error)}`);
      return 'light';
    }
  });
  const [headerNow, setHeaderNow] = useState(() => new Date());
  const [profileOpen, setProfileOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const profileButtonRef = useRef(null);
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
    const timer = window.setInterval(() => setHeaderNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.error(`Unable to persist the selected theme: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [theme]);

  useEffect(() => {
    if (!profileOpen) return undefined;

    const handleOutsidePointerDown = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) setProfileOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

  useEffect(() => {
    if (!defenseTourOpen || defenseTourStep < 1) return;
    const step = DEFENSE_STEPS[defenseTourStep - 1];
    if (!step || activeTab !== step.tab) return;
    const target = document.getElementById(step.targetId);
    if (!target) {
      console.error(`Defense walkthrough target "#${step.targetId}" was not found.`);
      return;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeTab, defenseTourOpen, defenseTourStep]);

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

  const goToDefenseStep = (step) => {
    const boundedStep = Math.max(0, Math.min(DEFENSE_STEPS.length - 1, step));
    setDefenseTourStep(boundedStep + 1);
    setActiveTab(DEFENSE_STEPS[boundedStep].tab);
  };

  const closeDefenseTour = () => {
    setDefenseTourOpen(false);
    setDefenseTourStep(0);
  };

  return (
    <div className="app-shell">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        circuitBreakerStatus={circuitBreakerStatus}
        onOpenDatasetExplorer={() => setDatasetExplorerOpen(true)}
        onOpenUsageHistory={() => setUsageHistoryOpen(true)}
        usageCount={usageHistory.length}
      />

      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-brand">
            <span className="topbar-kicker">AgriTrace</span>
            <strong>Multivariate Price Forecasting & Supply Chain Security</strong>
          </div>
          <div className="topbar-actions">
            <span className="topbar-date">{new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(headerNow)}</span>
            <div className="profile-menu" ref={profileMenuRef}>
              <button
                type="button"
                ref={profileButtonRef}
                className="profile-button"
                aria-label="User profile"
                aria-haspopup="dialog"
                aria-expanded={profileOpen}
                aria-controls={profileOpen ? 'profile-popover' : undefined}
                title="Project workspace"
                onClick={() => setProfileOpen((open) => !open)}
              >
                <UserRound size={17} />
              </button>
              {profileOpen && (
                <section id="profile-popover" className="profile-popover" role="dialog" aria-label="Workspace profile">
                  <div className="profile-popover-heading">
                    <span className="profile-popover-icon"><UserRound size={17} /></span>
                    <div>
                      <span className="profile-popover-label">Role</span>
                      <strong>Research Auditor</strong>
                      <small>(Pampanga Regional Workspace)</small>
                    </div>
                  </div>
                  <dl className="profile-popover-details">
                    <div>
                      <dt>Cryptographic Mode</dt>
                      <dd>SHA-256 + NIST P-256 (Demo)</dd>
                    </div>
                    <div>
                      <dt>Dataset Scope</dt>
                      <dd>Historical series through May 30, 2026</dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    className="profile-settings-action"
                    onClick={() => {
                      setActiveTab('settings');
                      setProfileOpen(false);
                    }}
                  >
                    Open Workspace Settings
                  </button>
                </section>
              )}
            </div>
          </div>
        </header>

      <main className="app-content">
        {(activeTab === 'dashboard' || activeTab === 'analytics') && (
          <OverviewDashboard
            onNavigate={setActiveTab}
            batches={batches}
            selectedCommodityId={selectedCommodityId}
            onSelectCommodity={setSelectedCommodityId}
            onOpenUsageHistory={() => setUsageHistoryOpen(true)}
            focusSection={activeTab === 'analytics' ? 'correlation-section' : null}
            defenseTourStep={defenseTourStep}
          />
        )}

        {activeTab === 'settings' && <SettingsView onNavigate={setActiveTab} theme={theme} onThemeChange={setTheme} />}

        {activeTab === 'reports' && (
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
        <div role="alert" className="fixed bottom-20 left-5 z-40 max-w-sm rounded-lg border px-3 py-2 text-[10px] shadow-lg theme-warning">
          {usageStorageError}
        </div>
      )}

      <div className="fixed bottom-5 right-5 z-40">
        {defenseTourOpen && (
          <div className="theme-surface mb-3 w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border theme-border p-4 shadow-xl backdrop-blur-md">
            <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
              <div>
                <h2 className="text-sm font-semibold theme-text-primary">Defense Walkthrough</h2>
                <p className="text-[11px] theme-text-secondary mt-1">Step {defenseTourStep || 1} of {DEFENSE_STEPS.length}: {DEFENSE_STEPS[(defenseTourStep || 1) - 1].title}</p>
              </div>
              <button onClick={closeDefenseTour} aria-label="Close defense walkthrough" className="theme-text-secondary theme-hover-surface rounded p-1 hover:text-current shrink-0">×</button>
            </div>
            <ol className="mt-3 space-y-1.5">
              {DEFENSE_STEPS.map((step, index) => (
                <li key={step.title}>
                  <button
                    onClick={() => goToDefenseStep(index)}
                    className={`w-full text-left text-xs rounded-lg px-2.5 py-2 ${defenseTourStep === index + 1 ? 'theme-subtle theme-text-success' : 'theme-text-secondary theme-hover-surface'}`}
                  >
                    {index + 1}. {step.title}
                  </button>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 mt-3">
              <button onClick={() => goToDefenseStep((defenseTourStep || 1) - 2)} disabled={(defenseTourStep || 1) <= 1} className="theme-text-secondary text-xs disabled:opacity-50">Previous</button>
              <button
                onClick={() => {
                  if (defenseTourStep >= DEFENSE_STEPS.length) {
                    closeDefenseTour();
                  } else {
                    goToDefenseStep(defenseTourStep || 0);
                  }
                }}
                className="text-xs font-semibold theme-text-success hover:opacity-80"
              >
                {defenseTourStep >= DEFENSE_STEPS.length ? 'Finish' : 'Next step'}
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
          className="theme-action-pill ml-auto flex flex-wrap items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold shadow-lg"
        >
          <Info className="w-4 h-4" />
          Defense Walkthrough
        </button>
      </div>

      {/* Footer with Capstone Research Disclaimers & Integrity Notes */}
      <footer className="app-footer">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 theme-text-success" />
              <span className="font-semibold theme-text-primary">AgriTrace Capstone Framework</span>
              <span>•</span>
              <span>Tamper-Evident Agricultural Price Forecasting in Region III (Pampanga)</span>
            </div>

            <div className="flex items-center gap-4 text-[11px] font-mono">
              <span className="flex flex-wrap items-center gap-1 theme-text-secondary">
                <Database className="w-3.5 h-3.5 theme-text-secondary" />
                Pampanga & NCR Datasets
              </span>
              <span className="flex flex-wrap items-center gap-1 theme-text-secondary">
                <GitCommit className="w-3.5 h-3.5 theme-text-secondary" />
                SHA-256 simulator / signature demo
              </span>
            </div>
          </div>

          {/* Explicit Capstone Section E Disclaimer */}
          <div className="p-2.5 rounded-xl border text-[11px] flex flex-wrap items-start gap-2 theme-subtle theme-border theme-text-secondary">
            <Info className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span className="min-w-0 flex-1">
              <strong>Methodological & Integrity Safeguard Note:</strong> The local hash demo can detect changes to its payload; the seeded signature strings are not validated with a trusted public key. Neither integrity metadata nor forecast scores establish economic correctness or guaranteed forecast accuracy.
            </span>
          </div>
        </div>
      </footer>
      </div>
    </div>
  );
}
