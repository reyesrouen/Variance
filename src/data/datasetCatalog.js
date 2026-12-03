export const DATASET_CATALOG = [
  {
    id: 'r-forecasts',
    type: 'bundled',
    key: 'forecasts',
    name: 'Pampanga R Forecasts',
    filename: 'pampanga_forecasts.csv',
    frequency: 'Weekly',
    region: 'Pampanga / Region III',
    classification: 'IAS 41 / IAS 2 valuation inputs',
    tags: ['R pipeline', 'forecasts', 'commodity prices']
  },
  {
    id: 'r-accuracy',
    type: 'bundled',
    key: 'accuracy',
    name: 'R Model Accuracy Metrics',
    filename: 'model_accuracy_metrics.csv',
    frequency: 'Model evaluation',
    region: 'Pampanga commodities',
    classification: 'IAS 41 / IAS 2 decision support',
    tags: ['R pipeline', 'MAE', 'RMSE', 'MAPE', 'MASE']
  },
  {
    id: 'r-sensitivity',
    type: 'bundled',
    key: 'sensitivity',
    name: 'R Price-Spike Sensitivity',
    filename: 'price_spike_sensitivity.csv',
    frequency: 'Weekly backtest',
    region: 'Pampanga commodities',
    classification: 'IAS 41 / IAS 2 risk monitoring',
    tags: ['R pipeline', 'spikes', 'precision', 'recall']
  },
  {
    id: 'r-diagnostics',
    type: 'bundled',
    key: 'diagnostics',
    name: 'R Model Diagnostics',
    filename: 'model_diagnostics.csv',
    frequency: 'Model evaluation',
    region: 'Pampanga commodities',
    classification: 'IAS 41 / IAS 2 decision support',
    tags: ['R pipeline', 'diagnostics', 'residuals']
  },
  {
    id: 'wfp-hdx',
    type: 'external',
    name: 'UN HDX / WFP Food Prices — Philippines',
    url: 'https://data.humdata.org/dataset/wfp-food-prices-for-philippines',
    frequency: 'Market observations; varies by source',
    region: 'Philippines',
    classification: 'IAS 2 inventory / NRV reference',
    tags: ['UN HDX', 'WFP', 'food prices', 'market']
  },
  {
    id: 'psa-openstat',
    type: 'external',
    name: 'PSA OpenSTAT — Retail & Farmgate Prices',
    url: 'https://openstat.psa.gov.ph/',
    frequency: 'Monthly / series-dependent',
    region: 'Philippines; regional series',
    classification: 'IAS 41 / IAS 2 market-price reference',
    tags: ['PSA', 'OpenSTAT', 'retail', 'farmgate']
  },
  {
    id: 'doe-fuel',
    type: 'external',
    name: 'DOE — Oil Price Watch',
    url: 'https://doe.gov.ph/oil-price-watch',
    frequency: 'Weekly price monitoring',
    region: 'North Luzon / Philippines',
    classification: 'IAS 41 costs to sell / transport input',
    tags: ['DOE', 'diesel', 'fuel', 'North Luzon']
  },
  ...['Clark', 'Cabanatuan', 'Iba', 'Subic Bay'].map((station) => ({
    id: `pagasa-${station.toLowerCase().replace(/ /g, '-')}`,
    type: 'external',
    name: `PAGASA Climatological Data — ${station}`,
    url: 'https://bagong.pagasa.dost.gov.ph/climate/climate-data',
    frequency: 'Climatological normals / request-based raw data',
    region: station,
    classification: 'IAS 41 / IAS 2 valuation and impairment input',
    tags: ['PAGASA', 'climate', 'weather', 'Region III', station]
  }))
];
