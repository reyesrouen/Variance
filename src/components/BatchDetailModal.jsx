import React, { useState } from 'react';
import { 
  X, 
  ShieldCheck, 
  ShieldAlert, 
  QrCode, 
  Copy, 
  Check, 
  FileText, 
  Lock, 
  ExternalLink,
  Thermometer,
  Truck,
  MapPin,
  Calendar,
  Building,
  Scale,
  DollarSign
} from 'lucide-react';

export default function BatchDetailModal({ batch, onClose, onTamperToggle }) {
  const [copied, setCopied] = useState(false);

  if (!batch) return null;

  const handleCopyManifest = () => {
    const manifestJson = JSON.stringify({
      file_name: `${batch.id.toLowerCase()}_manifest.json`,
      batch_id: batch.id,
      commodity: batch.commodity,
      variety: batch.variety,
      ias41_classification: batch.ias41Classification,
      harvest_timestamp: batch.harvestTimestamp,
      quantity_kg: batch.quantityKg,
      gross_spot_rate_php: batch.unitPricePhp,
      fvlcts_carrying_rate_php: batch.fvlctsPerKg,
      total_carrying_value_php: batch.totalCarryingValuePhp,
      current_temperature_c: batch.currentTemperatureC,
      sha256_hash: batch.manifestHash,
      signature_ecdsa: batch.signatureEcdsa,
      signer_authority: batch.signerAuthority,
      public_key: batch.publicKey,
      timestamp: batch.timestamp
    }, null, 2);

    navigator.clipboard.writeText(manifestJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 theme-overlay backdrop-blur-md animate-in fade-in duration-200">
      <div className="theme-surface border theme-border rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 p-6 border-b theme-border sticky top-0 theme-surface backdrop-blur-md z-10">
          <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
            <div className={`p-2.5 rounded-xl border ${
              batch.tampered
                ? 'bg-red-500/15 border-red-500/30 text-red-400'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            }`}>
              {batch.tampered ? <ShieldAlert className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h3 className="text-lg font-bold theme-text-primary">{batch.id}</h3>
                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  batch.tampered
                    ? 'theme-badge-danger font-bold'
                    : 'theme-badge-demo'
                }`}>
                  {batch.tampered ? 'TAMPERED / UPDATE BLOCKED' : 'DEMO MANIFEST'}
                </span>
              </div>
              <p className="text-xs theme-text-secondary mt-0.5">{batch.commodity} • {batch.variety}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 theme-text-secondary theme-hover-surface rounded-xl transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6">
          {/* QR Code & Provenance Summary Card */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 theme-subtle border theme-border rounded-2xl p-4 items-center">
            {/* 2D QR Matrix */}
            <div className="theme-qr-surface flex flex-col items-center justify-center p-3 rounded-xl shadow-inner mx-auto w-36 h-36">
              <div className="grid grid-cols-7 gap-1 w-full h-full p-1 theme-qr-background">
                {Array.from({ length: 49 }).map((_, i) => {
                  const isCorner = 
                    (i < 3 || (i >= 7 && i < 10) || (i >= 14 && i < 17)) ||
                    (i % 7 >= 4 && i < 21) ||
                    (i >= 28 && i % 7 < 3);
                  const isRandom = (i * 19 + 5) % 4 === 0 || (i * 29 + 11) % 5 === 0;
                  return (
                    <div
                      key={i}
                      className={`rounded-[1px] ${isCorner || isRandom ? 'theme-qr-pixel' : 'bg-transparent'}`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-2 space-y-2 text-xs">
              <div className="flex flex-wrap justify-between gap-2 min-w-0 border-b theme-border pb-1.5">
                <span className="theme-text-secondary">IAS 41 Classification:</span>
                <span className="font-mono font-bold theme-text-success">{batch.ias41Classification}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 min-w-0 border-b theme-border pb-1.5">
                <span className="theme-text-secondary">Point of Harvest Cutover:</span>
                <span className="font-mono theme-text-primary break-all">{batch.harvestTimestamp}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 min-w-0 border-b theme-border pb-1.5">
                <span className="theme-text-secondary">Total FVLCTS Carrying Amount:</span>
                <span className="font-mono font-bold theme-text-primary">
                  PHP {batch.totalCarryingValuePhp?.toLocaleString()} (₱{batch.fvlctsPerKg}/kg)
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 min-w-0 border-b theme-border pb-1.5">
                <span className="theme-text-secondary">Gross Spot Valuation:</span>
                <span className="font-mono theme-text-primary">
                  PHP {batch.totalGrossValuePhp?.toLocaleString()} (₱{batch.unitPricePhp}/kg)
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 min-w-0">
                <span className="theme-text-secondary">Regulatory Certifier:</span>
                <span className="theme-text-primary text-right break-words max-w-[200px]">{batch.signerAuthority}</span>
              </div>
            </div>
          </div>

          {/* IAS 41 Financial Ledger Details */}
          {batch.financialLedger && (
            <div className="theme-subtle border theme-border rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 text-xs font-semibold theme-text-primary">
                <span className="flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 theme-text-success" />
                  IAS 41 Financial Valuation Breakdown
                </span>
                <span className="font-mono text-[10px] theme-text-success">{batch.financialLedger.reportingStandard}</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                <div className="theme-surface border theme-border p-2 rounded-lg">
                  <span className="theme-text-secondary block text-[10px]">Initial Standing Crop:</span>
                  <span className="theme-text-primary">₱{batch.financialLedger.initialBiologicalValue?.toLocaleString()}</span>
                </div>
                <div className="theme-surface border theme-border p-2 rounded-lg">
                  <span className="theme-text-secondary block text-[10px]">Harvest Fair Value:</span>
                  <span className="theme-text-primary">₱{batch.financialLedger.harvestFairValue?.toLocaleString()}</span>
                </div>
                <div className="theme-surface border theme-border p-2 rounded-lg">
                  <span className="theme-text-secondary block text-[10px]">Unrealized Bio Gain:</span>
                  <span className="theme-text-success font-bold">+₱{batch.financialLedger.unrealizedBioGainLoss?.toLocaleString()}</span>
                </div>
                <div className="theme-surface border theme-border p-2 rounded-lg">
                  <span className="theme-text-secondary block text-[10px]">Costs to Sell Deducted:</span>
                  <span className="theme-text-warning">-₱{batch.financialLedger.estimatedCostsToSellDeducted?.toLocaleString()}</span>
                </div>
              </div>
            </div>
          )}

          {/* Cryptographic Manifest Viewer */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <h4 className="text-xs font-semibold theme-text-primary flex items-center gap-1.5 min-w-0">
                <Lock className="w-3.5 h-3.5 theme-text-success" />
                Manifest Hash & Signature Fields (Demo)
              </h4>
              <button
                onClick={handleCopyManifest}
                className="flex items-center gap-1 text-[11px] theme-text-success hover:opacity-80 font-medium transition cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </button>
            </div>

            <div className="theme-subtle border theme-border rounded-xl p-4 font-mono text-[11px] theme-text-primary space-y-2 overflow-x-auto">
              <div>
                <span className="theme-text-secondary">"sha256_hash": </span>
                <span className={`break-all ${batch.tampered ? 'theme-text-danger font-bold' : 'theme-text-success'}`}>
                  "{batch.manifestHash}"
                </span>
              </div>
              <div>
                <span className="theme-text-secondary">"signature_ecdsa": </span>
                <span className="theme-text-secondary break-all">"{batch.signatureEcdsa}"</span>
              </div>
              <div>
                <span className="theme-text-secondary">"public_key": </span>
                <span className="theme-text-info break-all">"{batch.publicKey}"</span>
              </div>
            </div>
            <p className="text-[10px] leading-relaxed theme-text-warning">The displayed signature is seeded demonstration data. This frontend does not perform ECDSA P-256 verification against a trusted public key.</p>
          </div>

          {/* Supply Chain Custody & Regulatory Steps */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold theme-text-primary flex items-center gap-1.5 min-w-0">
              <Truck className="w-3.5 h-3.5 text-purple-700" />
              Chain of Custody Blocks & Regulatory Checkpoints
            </h4>

            <div className="space-y-2.5">
              {batch.stages.map((stage) => (
                <div
                  key={stage.stageNumber}
                  className="theme-subtle border theme-border p-3 rounded-xl space-y-1.5 text-xs font-mono"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 font-sans">
                    <span className="font-semibold theme-text-primary min-w-0">
                      Stage {stage.stageNumber}: {stage.title}
                    </span>
                    <span className="theme-badge-ok text-[10px] px-2 py-0.5 rounded-full">
                      {stage.regulatoryBody}
                    </span>
                  </div>
                  <div className="text-[11px] theme-text-secondary font-sans flex flex-wrap justify-between gap-2 min-w-0">
                    <span className="min-w-0 break-words">{stage.operator} • {stage.location}</span>
                    <span className="theme-text-success font-mono">
                      Carrying: ₱{stage.valuationAtStage?.fvlctsPerKg || batch.fvlctsPerKg}/kg
                    </span>
                  </div>
                  <div className="text-[10px] theme-text-secondary flex flex-wrap items-center gap-2 min-w-0 pt-1 border-t theme-border">
                    <span>Block Hash:</span>
                    <span className="theme-text-secondary break-all">{stage.blockHash}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Modal Footer: Circuit Breaker Simulation */}
        <div className="theme-subtle p-6 border-t theme-border flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="text-xs theme-text-secondary min-w-0">
            Simulate data mutation to test the R verification gate circuit breaker.
          </div>
          <button
            onClick={() => onTamperToggle(batch.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
              batch.tampered
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                : 'bg-red-500/20 hover:bg-red-500/30 theme-text-danger border border-red-500/40'
            }`}
          >
            {batch.tampered ? 'Restore Authentic Payload' : 'Inject Tamper Mutation'}
          </button>
        </div>
      </div>
    </div>
  );
}
