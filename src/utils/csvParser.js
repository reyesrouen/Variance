export function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(value);
      value = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(value);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      value = '';
    } else {
      value += character;
    }
  }

  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  row.push(value);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  if (rows.length < 2) throw new Error('CSV must include a header and at least one data row.');

  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ''));
  if (headers.some((header) => !header)) throw new Error('CSV contains an empty column name.');

  return {
    headers,
    records: rows.slice(1).map((cells) =>
      Object.fromEntries(headers.map((header, index) => [header, (cells[index] || '').trim()]))
    )
  };
}

const normalizeHeader = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

const numberValue = (value) => {
  if (value === undefined || value === null || value.trim() === '') return null;
  const parsed = Number(value.replace(/,/g, '').replace(/%/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};

export function parseAccuracyRecords(headers, records) {
  const normalizedHeaders = headers.map((header) => [normalizeHeader(header), header]);
  const rows = [];

  records.forEach((record) => {
    const normalizedRecord = Object.fromEntries(
      Object.entries(record).map(([key, value]) => [normalizeHeader(key), value])
    );
    const model = normalizedRecord.model || normalizedRecord.modelname || normalizedRecord.algorithm || normalizedRecord.bestmodel || 'Model not specified';
    const horizonValue = normalizedRecord.horizon || normalizedRecord.horizonweeks || normalizedRecord.weekahead || '';
    const horizon = Number((horizonValue.match(/\d+/) || [])[0]);
    const metadata = {
      commodity: normalizedRecord.commodity || '',
      split: normalizedRecord.split || normalizedRecord.evaluationscope || '',
      observations: numberValue(normalizedRecord.observations)
    };

    if (horizon) {
      const metrics = {};
      ['mae', 'rmse', 'mape', 'mase'].forEach((metric) => {
        const key = normalizedHeaders.find(([normalized]) => normalized === metric || normalized.endsWith(metric));
        if (key) metrics[metric] = numberValue(record[key[1]]);
      });
      if (Object.values(metrics).some((value) => value !== null)) {
        rows.push({ model, horizon, ...metadata, ...metrics });
      }
      return;
    }

    const directMetrics = {};
    ['mae', 'rmse', 'mape', 'mase'].forEach((metric) => {
      const key = normalizedHeaders.find(([normalized]) => normalized === metric);
      if (key) directMetrics[metric] = numberValue(record[key[1]]);
    });
    if (Object.values(directMetrics).some((value) => value !== null)) {
      rows.push({ model, horizon: null, ...metadata, ...directMetrics });
      return;
    }

    [1, 2, 4].forEach((week) => {
      const metrics = {};
      ['mae', 'rmse', 'mape', 'mase'].forEach((metric) => {
        const key = normalizedHeaders.find(([normalized]) =>
          new RegExp(`^(?:(?:h|horizon|week)?${week}(?:week|w)?${metric}|${metric}(?:h|horizon|week)?${week}(?:week|w)?)$`).test(normalized)
        );
        if (key) metrics[metric] = numberValue(record[key[1]]);
      });
      if (Object.values(metrics).some((value) => value !== null)) {
        rows.push({ model, horizon: week, ...metadata, ...metrics });
      }
    });
  });

  return rows;
}
