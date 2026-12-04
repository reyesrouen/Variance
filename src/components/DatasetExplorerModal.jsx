import React, { useMemo, useState } from 'react';
import { ExternalLink, FileUp, Search, X } from 'lucide-react';
import { DATASET_CATALOG } from '../data/datasetCatalog';
import { parseCsv } from '../utils/csvParser';

const MAX_CUSTOM_CSV_BYTES = 1024 * 1024;

function validateCsvText(text) {
  if (new Blob([text]).size > MAX_CUSTOM_CSV_BYTES) {
    throw new Error('CSV files must be 1 MB or smaller.');
  }
  const parsed = parseCsv(text);
  if (!parsed.headers.length || !parsed.records.length) {
    throw new Error('The CSV must include a header row and at least one data row.');
  }
  return parsed;
}

export default function DatasetExplorerModal({
  isOpen,
  customDatasets,
  query,
  onQueryChange,
  onClose,
  onSelectDataset,
  onAddCustomDataset,
  onSearch
}) {
  const [datasetName, setDatasetName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [csvUrl, setCsvUrl] = useState('');
  const [error, setError] = useState('');
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);

  const results = useMemo(() => {
    const datasets = [
      ...DATASET_CATALOG,
      ...customDatasets.map((dataset) => ({
        ...dataset,
        type: 'custom',
        frequency: 'User supplied',
        region: 'Custom dataset',
        classification: 'Unclassified — confirm before valuation use',
        tags: ['custom CSV', dataset.filename]
      }))
    ];
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return datasets;
    return datasets.filter((dataset) =>
      [
        dataset.name,
        dataset.filename,
        dataset.frequency,
        dataset.region,
        dataset.classification,
        ...(dataset.tags || [])
      ].filter(Boolean).join(' ').toLowerCase().includes(normalizedQuery)
    );
  }, [customDatasets, query]);

  if (!isOpen) return null;

  const addDataset = (name, text, source, url = '') => {
    try {
      validateCsvText(text);
      onAddCustomDataset({
        filename: name.trim() || 'custom_dataset.csv',
        text,
        source,
        url
      });
      setCsvText('');
      setCsvUrl('');
      setDatasetName('');
      setError('');
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : String(validationError));
    }
  };

  const handleFile = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Choose a .csv file.');
      return;
    }
    if (file.size > MAX_CUSTOM_CSV_BYTES) {
      setError('CSV files must be 1 MB or smaller.');
      return;
    }
    addDataset(file.name, await file.text(), 'upload');
  };

  const handleUrlLoad = async (event) => {
    event.preventDefault();
    setError('');
    let url;
    try {
      url = new URL(csvUrl);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Use an HTTP or HTTPS URL.');
    } catch (urlError) {
      setError(urlError instanceof Error ? urlError.message : 'Enter a valid CSV URL.');
      return;
    }
    setIsLoadingUrl(true);
    try {
      const response = await fetch(url.toString(), { credentials: 'omit', mode: 'cors' });
      if (!response.ok) throw new Error(`CSV request failed with status ${response.status}.`);
      const text = await response.text();
      const nameFromUrl = url.pathname.split('/').pop() || 'remote_dataset.csv';
      addDataset(datasetName || nameFromUrl, text, 'url', url.toString());
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : String(fetchError));
    } finally {
      setIsLoadingUrl(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center theme-overlay p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="dataset-explorer-title">
      <div className="theme-surface max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border theme-border p-5 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <h2 id="dataset-explorer-title" className="text-lg font-bold theme-text-primary">Dataset Explorer</h2>
            <p className="mt-1 text-xs theme-text-secondary">Search bundled analytics and Philippine research archives, or add a custom CSV.</p>
          </div>
          <button onClick={onClose} aria-label="Close dataset explorer" className="theme-text-secondary theme-hover-surface rounded-lg p-1 hover:text-current shrink-0"><X className="h-5 w-5" /></button>
        </div>

        <form
          className="mt-4 flex flex-wrap gap-2 min-w-0"
          onSubmit={(event) => {
            event.preventDefault();
            onSearch(query);
          }}
        >
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-2.5 h-4 w-4 theme-text-secondary" />
            <input
              autoFocus
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search forecasts, food prices, fuel, station, or commodity…"
              className="theme-input w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm outline-none focus:border-emerald-500"
            />
          </div>
          <button type="submit" className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400">Search</button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
            {results.map((dataset) => (
              <div key={dataset.id} className="theme-subtle border theme-border rounded-xl p-3">
                <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold theme-text-primary break-words">{dataset.name}</h3>
                    {dataset.filename && <p className="mt-0.5 font-mono text-[10px] theme-text-secondary break-all">{dataset.filename}</p>}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {(dataset.tags || []).map((tag) => <span key={tag} className="theme-border theme-text-secondary rounded-full border px-2 py-0.5 text-[9px]">{tag}</span>)}
                    </div>
                    <p className="mt-2 text-[10px] leading-relaxed theme-text-secondary">
                      {dataset.frequency} · {dataset.region} · {dataset.classification}
                    </p>
                  </div>
                  {dataset.type === 'external' ? (
                    <a href={dataset.url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-500/30 px-2.5 py-1.5 text-[10px] font-semibold text-cyan-800 hover:bg-cyan-500/10">
                      Open source <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <button onClick={() => onSelectDataset(dataset)} className="shrink-0 rounded-lg border border-emerald-500/30 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-500/10">
                      {dataset.type === 'custom' ? 'Load CSV' : 'Open in R Pipeline'}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!results.length && <p className="theme-border rounded-xl border border-dashed p-5 text-center text-xs theme-text-secondary">No datasets match this search.</p>}
          </div>

          <div className="theme-subtle theme-border space-y-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold theme-text-primary"><FileUp className="h-4 w-4 text-emerald-700" /> Add a custom CSV</div>
            <label className="theme-border theme-text-secondary block cursor-pointer rounded-lg border px-3 py-2 text-center text-xs hover:border-emerald-500/50">
              Upload CSV (max 1 MB)
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={handleFile} />
            </label>
            <div className="border-t theme-border pt-3">
              <label className="mb-1 block text-[10px] theme-text-secondary" htmlFor="custom-csv-name">Dataset name (optional)</label>
              <input id="custom-csv-name" value={datasetName} onChange={(event) => setDatasetName(event.target.value)} placeholder="e.g. farmgate_prices.csv" className="theme-input w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-emerald-500" />
              <label className="mb-1 mt-2 block text-[10px] theme-text-secondary" htmlFor="custom-csv-text">Paste CSV text</label>
              <textarea id="custom-csv-text" value={csvText} onChange={(event) => setCsvText(event.target.value)} rows={5} placeholder="date,commodity,price&#10;..." className="theme-input w-full resize-y rounded-lg border px-3 py-2 font-mono text-[10px] outline-none focus:border-emerald-500" />
              <button onClick={() => addDataset(datasetName || 'pasted_dataset.csv', csvText, 'paste')} disabled={!csvText.trim()} className="theme-button-secondary theme-border mt-2 w-full rounded-lg px-3 py-2 text-xs font-semibold hover:bg-slate-100 disabled:opacity-40">Add pasted CSV to R Pipeline</button>
            </div>
            <form onSubmit={handleUrlLoad} className="border-t theme-border pt-3">
              <label htmlFor="custom-csv-url" className="mb-1 block text-[10px] theme-text-secondary">Load CSV from URL (server must allow CORS)</label>
              <input id="custom-csv-url" type="url" required value={csvUrl} onChange={(event) => setCsvUrl(event.target.value)} placeholder="https://example.org/data.csv" className="theme-input w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-emerald-500" />
              <button type="submit" disabled={isLoadingUrl || !csvUrl.trim()} className="theme-button-secondary theme-border mt-2 w-full rounded-lg px-3 py-2 text-xs font-semibold hover:bg-slate-100 disabled:opacity-40">{isLoadingUrl ? 'Fetching CSV…' : 'Fetch and add URL CSV'}</button>
            </form>
            {error && <p role="alert" className="text-[11px] text-rose-700">{error}</p>}
            <p className="text-[9px] leading-relaxed theme-text-secondary">Custom rows are shown for inspection; verify provenance and units before using them for financial reporting. URL imports are subject to the source server’s CORS policy.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
