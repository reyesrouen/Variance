import React from 'react';
import { Activity, RotateCcw, Trash2, X } from 'lucide-react';

export default function UsageHistoryPanel({ entries, isOpen, onToggle, onClear, onRestore }) {
  return (
    <div className="fixed bottom-5 left-5 z-40">
      {isOpen && (
        <section className="theme-surface theme-border mb-3 w-[min(26rem,calc(100vw-2.5rem))] overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-md" aria-label="Recent Activity and Usage History">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 border-b theme-border p-3">
            <div>
              <h2 className="text-sm font-semibold theme-text-primary">Recent Activity &amp; Usage History</h2>
              <p className="text-[10px] theme-text-secondary">SHA-256 fingerprints · stored in this browser</p>
            </div>
            <button onClick={onToggle} aria-label="Close usage history" className="theme-text-secondary theme-hover-surface rounded p-1 hover:text-current shrink-0"><X className="h-4 w-4" /></button>
          </div>
          <div className="max-h-[55vh] space-y-2 overflow-y-auto p-3">
            {!entries.length && <p className="py-5 text-center text-xs theme-text-secondary">No activity recorded yet.</p>}
            {entries.map((entry) => (
              <article key={entry.id} className="theme-subtle theme-border rounded-lg border p-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-xs font-medium theme-text-primary break-words">{entry.summary}</p>
                    <p className="mt-1 text-[9px] theme-text-secondary break-words">{new Date(entry.timestamp).toLocaleString()} · {entry.tag}</p>
                    <p className="mt-1 font-mono text-[9px] theme-text-success break-all">SHA-256 {(entry.digest || 'unavailable').slice(0, 16)}…</p>
                  </div>
                  <button onClick={() => onRestore(entry)} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/30 px-2 py-1 text-[9px] font-semibold text-emerald-800 hover:bg-emerald-500/10" title="Re-run or restore this state">
                    <RotateCcw className="h-3 w-3" /> Restore
                  </button>
                </div>
              </article>
            ))}
          </div>
          <div className="border-t theme-border p-2">
            <button onClick={onClear} disabled={!entries.length} className="theme-text-secondary theme-hover-surface inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10px] hover:text-rose-700 disabled:opacity-40">
              <Trash2 className="h-3 w-3" /> Clear History
            </button>
          </div>
        </section>
      )}
      <button onClick={onToggle} className="theme-action-pill flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold shadow-lg">
        <Activity className="h-4 w-4 text-emerald-700" /> Activity ({entries.length})
      </button>
    </div>
  );
}
