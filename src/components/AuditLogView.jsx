import React, { useState } from 'react';
import { 
  FileCheck2, 
  ShieldCheck, 
  Lock, 
  Key, 
  RefreshCw, 
  CheckCircle2, 
  Copy, 
  Check, 
  AlertTriangle,
  FileCode,
  Terminal,
  Database,
  X
} from 'lucide-react';
import { sha256Sync, generateEcdsaSignature } from '../utils/cryptoSimulator';

export default function AuditLogView({ circuitBreakerStatus, defenseTourStep }) {
  const [testPayload, setTestPayload] = useState('date,price_php_kg,diesel_index,typhoon_impact_index\n2026-01-04,180.0,100.0,0');
  const [copiedField, setCopiedField] = useState(null);
  const [auditRunning, setAuditRunning] = useState(false);
  const [auditCompleted, setAuditCompleted] = useState(true);
  const [registryOpen, setRegistryOpen] = useState(false);

  const dataSources = [
    {
      name: 'PSA retail prices',
      agency: 'Philippine Statistics Authority',
      coverage: 'Market-price series are referenced by the project; original downloaded source files are not included here.',
      cadence: 'Source frequency varies; bundled series preserve their listed observation dates.',
      samplePayload: 'PSA|Pampanga retail commodity prices|PHP/kg|weekly'
    },
    {
      name: 'DOE Region III fuel reports',
      agency: 'Department of Energy — Oil Industry Management Bureau',
      coverage: 'Fuel values appear as project predictor fields; source report dates are not verified for time-series use.',
      cadence: 'No connected, date-validated fuel series is available in this workspace.',
      samplePayload: 'DOE|Region III Pampanga|RON 91 gasoline|diesel|PHP/L'
    },
    {
      name: 'PAGASA 30-year normals',
      agency: 'Philippine Atmospheric, Geophysical and Astronomical Services Administration',
      coverage: 'Station climatological normals and rainfall context for Pampanga / Clark.',
      cadence: '30-year climatological normals; these are not historical weather observations.',
      samplePayload: 'PAGASA|Pampanga Clark station|30-year normals|rainfall'
    }
  ];

  // Compute a real payload hash and a non-cryptographic signature demonstration.
  const liveHash = sha256Sync(testPayload);
  const liveSignature = generateEcdsaSignature(liveHash);

  const manifestAuditList = [
    {
      artifact: 'data/raw/ncr_red_onions_weekly.csv',
      stage: '01_manifest_gen.R',
      sha256: '3d9559a43610779de9f3ea74e327cc21dea220a264e459ef9f51405613f1f703',
      signature: '304402206834e59ec5677ead46e99c3ce8031a5bc017a890f3ded5a6bd9364b0548db949022078d816a92d82828c1c10a247a30319503f326b856ca2b3ad08855a674add1c35',
      status: 'DEMO ONLY',
      algorithm: 'Signature sample'
    },
    {
      artifact: 'data/raw/Commodities_pampanga_filtered.csv',
      stage: '01_manifest_gen.R',
      sha256: 'fa208b04a80ec6ef1d595c27f3c4db5475ff87bb729bc489d2d4807a514d2301',
      signature: '3044022045e8910a129038ba7721890cf2210081a9bc77180220881903ba88219087c2b01984288cfa990184ca7719873bac019827364188ca00',
      status: 'DEMO ONLY',
      algorithm: 'Signature sample'
    },
    {
      artifact: 'data/raw/Fuel_Prices_Pampanga_filtered.csv',
      stage: '01_manifest_gen.R',
      sha256: '8cb2f085189e4726bfcfbc705fa75069a7c64a5113d09a05b382d334547b71ea',
      signature: '304402209914bca8210381eefc9135702bbd038237e1990c2941fa4bc88195a620b7ea020220194bc02816f194726ac8726b149b5523097b6651a221f7e02b28198f7e221389',
      status: 'DEMO ONLY',
      algorithm: 'Signature sample'
    },
    {
      artifact: 'data/processed/pampanga_aligned_weekly.csv',
      stage: '03_data_alignment.R',
      sha256: '4a991823bc0198ca77321908fae8812678bb319808a287ce884218bbca772189',
      signature: '30440220771890fae12089bac19808a287ce884218bbca7721890cf2210081a9bc77180220881903ba88219087c2b01984288cfa990184ca7719873bac019827364188ca00',
      status: 'DEMO ONLY',
      algorithm: 'Signature sample'
    },
    {
      artifact: 'data/processed/model_accuracy_metrics.csv',
      stage: '06_evaluate_models.R',
      sha256: '0188fa90bc8e174209fae8812678bb319808a287ce884218bbca7721890cf221',
      signature: '304502210081a9bc77180220881903ba88219087c2b01984288cfa990184ca7719873bac019827364188ca00',
      status: 'DEMO ONLY',
      algorithm: 'Signature sample'
    }
  ];

  const handleCopy = (text, field) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const triggerAuditRun = () => {
    setAuditRunning(true);
    setAuditCompleted(false);
    setTimeout(() => {
      setAuditRunning(false);
      setAuditCompleted(true);
    }, 900);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Cryptographic Audit Demonstration</h1>
            <span className="theme-badge-demo text-xs font-mono px-2 py-0.5">
              Demo only · reference records
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl">
            Sample artifact metadata and an interactive SHA-256 payload calculator. Source files and trusted-key signature verification are not connected in this workspace.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 self-start sm:self-auto">
          <button
            onClick={() => setRegistryOpen(true)}
            className="flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-800 border border-cyan-500/30 transition cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            Data Provenance Registry
          </button>
          <button
            onClick={triggerAuditRun}
            disabled={auditRunning}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${auditRunning ? 'animate-spin' : ''}`} />
            <span>{auditRunning ? 'Refreshing demo status...' : 'Refresh demo status'}</span>
          </button>
        </div>
      </div>

      {/* Audit Certificate Badge */}
      {auditCompleted && (
        <div className="theme-mint-banner border rounded-2xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="theme-subtle theme-text-success theme-border p-2.5 rounded-xl border">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="theme-text-on-mint text-sm font-semibold">
                DEMO CATALOG LOADED: NO LIVE ARTIFACTS VERIFIED
              </h3>
              <p className="theme-text-on-mint text-xs mt-0.5 font-mono">
                5 reference records shown; signatures are not checked against trusted public keys.
              </p>
            </div>
          </div>
          <span className="theme-badge-demo text-xs font-mono px-2.5 py-1 shrink-0">
            DEMO DATA
          </span>
        </div>
      )}

      {/* Reference Manifest Catalog */}
      <div id="audit-manifest-verification" className={`bg-white border border-slate-200 rounded-2xl p-5 backdrop-blur-sm space-y-4 ${defenseTourStep === 4 ? 'ring-2 ring-emerald-600 ring-offset-2 ring-offset-white' : ''}`}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
            <FileCode className="w-4 h-4 text-emerald-700" />
            Referenced Artifacts & Sample Signatures
          </h3>
          <span className="text-xs font-mono text-amber-800">SHA-256 sample / signature unverified</span>
        </div>

        {registryOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 theme-overlay backdrop-blur-sm" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setRegistryOpen(false);
          }}>
            <section role="dialog" aria-modal="true" aria-labelledby="registry-title" className="theme-surface-elevated theme-border w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl border shadow-2xl">
              <header className="theme-surface-elevated sticky top-0 z-10 flex items-center justify-between gap-4 border-b theme-border p-5 backdrop-blur">
                <div>
                  <h2 id="registry-title" className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Database className="w-4 h-4 text-cyan-700" />
                    Data Provenance Registry
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">Source metadata and reproducible SHA-256 sample digests.</p>
                </div>
                <button onClick={() => setRegistryOpen(false)} aria-label="Close data provenance registry" className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                  <X className="w-4 h-4" />
                </button>
              </header>
              <div className="p-5 space-y-3">
                {dataSources.map((source) => (
                  <article key={source.name} className="theme-subtle theme-border rounded-xl border p-4 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{source.name}</h3>
                      <span className="text-[10px] font-mono text-cyan-800">{source.agency}</span>
                    </div>
                    <p className="text-xs text-slate-600">{source.coverage}</p>
                    <p className="text-[11px] text-slate-500">{source.cadence}</p>
                    <div className="pt-2 border-t border-slate-200">
                      <span className="text-[10px] text-slate-500 block mb-1">Sample SHA-256 of source reference metadata</span>
                      <code className="text-[11px] font-mono text-emerald-800 break-all">{sha256Sync(source.samplePayload)}</code>
                    </div>
                  </article>
                ))}
                <p className="text-[11px] leading-relaxed text-amber-900/80 bg-amber-50 border border-amber-500/20 rounded-lg p-3">
                  These are demonstration digests of the source-reference strings shown above, not checksums published by PSA, DOE, or PAGASA and not substitutes for validating the original downloaded files against the R audit manifest.
                </p>
              </div>
            </section>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600 text-[11px]">
                <th className="pb-2.5">Pipeline Artifact</th>
                <th className="pb-2.5">Stage</th>
                <th className="pb-2.5">SHA-256 Payload Digest</th>
                <th className="pb-2.5">Algorithm</th>
                <th className="pb-2.5 text-right">Record Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-600">
              {manifestAuditList.map((item, idx) => (
                <tr key={item.artifact} className="hover:bg-slate-50 transition">
                  <td className="py-3 font-semibold text-slate-800">{item.artifact}</td>
                  <td className="py-3 text-slate-600">{item.stage}</td>
                  <td className="py-3 text-emerald-700/90 font-mono">
                    <span className="truncate inline-block max-w-[260px]">{item.sha256}</span>
                  </td>
                  <td className="py-3 text-slate-600">{item.algorithm}</td>
                  <td className="py-3 text-right">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 text-[10px] font-bold">
                      ✔ {item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive SHA-256 and Signature Demonstration */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 backdrop-blur-sm space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-cyan-700" />
            Interactive Cryptographic Payload Calculator
          </h3>
          <p className="text-xs text-slate-600 mt-1">
            Edit the payload to recalculate SHA-256. The accompanying signature-shaped value is deterministic demo output, not a cryptographic signature.
          </p>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-mono text-slate-600">Input Data Payload (Raw CSV String):</label>
          <textarea
            rows={3}
            value={testPayload}
            onChange={(e) => setTestPayload(e.target.value)}
            className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs font-mono text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
          />
        </div>

        {/* Live Output */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between text-slate-600">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-700" />
                Computed SHA-256 Digest:
              </span>
              <button
                onClick={() => handleCopy(liveHash, 'hash')}
                className="text-[11px] text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer"
              >
                {copiedField === 'hash' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedField === 'hash' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="text-emerald-700 break-all bg-white p-2 rounded border border-slate-200">
              {liveHash}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between text-slate-600">
              <span className="flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-purple-700" />
                Demo Signature Bytes (Not ECDSA):
              </span>
              <button
                onClick={() => handleCopy(liveSignature, 'sig')}
                className="text-[11px] text-purple-700 hover:text-purple-800 flex items-center gap-1 cursor-pointer"
              >
                {copiedField === 'sig' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedField === 'sig' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="text-purple-800 break-all bg-white p-2 rounded border border-slate-200">
              {liveSignature}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
