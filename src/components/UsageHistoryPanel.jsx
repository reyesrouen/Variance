import React from 'react';
import { Activity, RotateCcw, Trash2, X } from 'lucide-react';

export default function UsageHistoryPanel({ entries, isOpen, onToggle, onClear, onRestore }) {
  return (
    <div className="fixed bottom-5 left-5 z-40">
      {isOpen && (
        <section className="mb-3 w-[min(26rem,calc(100vw-2.5rem))] overflow-hidden rounded-2xl border border-slate-700 bg-slate-900/95 shadow-2xl shadow-black/40 backdrop-blur-md" aria-label="Recent Activity and Usage History">
          <div className="flex items-center justify-between border-b border-slate-800 p-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Recent Activity &amp; Usage History</h2>
              <p className="text-[10px] text-slate-500">SHA-256 fingerprints · stored in this browser</p>
            </div>
            <button onClick={onToggle} aria-label="Close usage history" className="text-slate-400 hover:text-white"><X className="h-4 w-4" /></button>
          </div>
          <div className="max-h-[55vh] space-y-2 overflow-y-auto p-3">
            {!entries.length && <p className="py-5 text-center text-xs text-slate-500">No activity recorded yet.</p>}
            {entries.map((entry) => (
              <article key={entry.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200">{entry.summary}</p>
                    <p className="mt-1 text-[9px] text-slate-500">{new Date(entry.timestamp).toLocaleString()} · {entry.tag}</p>
                    <p className="mt-1 font-mono text-[9px] text-emerald-400/80">SHA-256 {(entry.digest || 'unavailable').slice(0, 16)}…</p>
                  </div>
                  <button onClick={() => onRestore(entry)} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/30 px-2 py-1 text-[9px] font-semibold text-emerald-300 hover:bg-emerald-500/10" title="Re-run or restore this state">
                    <RotateCcw className="h-3 w-3" /> Restore
                  </button>
                </div>
              </article>
            ))}
          </div>
          <div className="border-t border-slate-800 p-2">
            <button onClick={onClear} disabled={!entries.length} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10px] text-slate-400 hover:bg-slate-800 hover:text-rose-300 disabled:opacity-40">
              <Trash2 className="h-3 w-3" /> Clear History
            </button>
          </div>
        </section>
      )}
      <button onClick={onToggle} className="flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900/95 px-4 py-2.5 text-xs font-semibold text-slate-200 shadow-lg shadow-black/30 hover:border-emerald-500/40 hover:text-emerald-200">
        <Activity className="h-4 w-4 text-emerald-400" /> Activity ({entries.length})
      </button>
    </div>
  );
}
