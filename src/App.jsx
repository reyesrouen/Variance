import React, { useState } from 'react';
import Navbar from './components/Navbar';
import DashboardView from './components/DashboardView';
import ForecastingView from './components/ForecastingView';
import ProvenanceLedgerView from './components/ProvenanceLedgerView';
import AuditLogView from './components/AuditLogView';
import { INITIAL_BATCHES } from './data/provenanceBatches';
import { verifyBatchIntegrity } from './utils/cryptoSimulator';
import { testImpairmentAndNRV } from './utils/ias41Valuation';
import { ShieldCheck, Database, GitCommit, Info } from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedCommodityId, setSelectedCommodityId] = useState('onions_red');
  const [batches, setBatches] = useState(INITIAL_BATCHES);
  const [circuitBreakerStatus, setCircuitBreakerStatus] = useState('OPERATIONAL'); // 'OPERATIONAL' | 'HALTED' | 'WARNING'
  const [tamperedInfo, setTamperedInfo] = useState(null);
  const [defenseTourOpen, setDefenseTourOpen] = useState(false);
  const [defenseTourStep, setDefenseTourStep] = useState(0);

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
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeTab === 'dashboard' && (
          <DashboardView
            onSelectCommodity={(id) => setSelectedCommodityId(id)}
            batches={batches}
            circuitBreakerStatus={circuitBreakerStatus}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        )}

        {activeTab === 'forecasting' && (
          <ForecastingView
            selectedCommodityId={selectedCommodityId}
            onSelectCommodity={(id) => setSelectedCommodityId(id)}
            defenseTourStep={defenseTourStep}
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
