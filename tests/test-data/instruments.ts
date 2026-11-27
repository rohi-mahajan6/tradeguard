// Expected values worked out by hand from the rules (circuit = prev close +/-20%, upper rounded
// down and lower rounded up to the 5 paise tick). They are not computed with the app's own code,
// so a bug in the app's rounding cannot also hide in the expected value.
export const TICK_SIZE = 5;
export const FEED_INTERVAL_MS = 1000;
// Long enough that a running feed would certainly have sent a tick.
export const QUIET_WINDOW_MS = FEED_INTERVAL_MS * 1.5;

export const instruments = [
  {
    symbol: 'KAVI',
    name: 'Kavi Textiles',
    prevClose: 9875,
    lowerCircuit: 7900,
    upperCircuit: 11850,
  },
  {
    symbol: 'LUMA',
    name: 'Luma Pharma',
    prevClose: 34515,
    lowerCircuit: 27615,
    upperCircuit: 41415,
  },
  {
    symbol: 'NOVX',
    name: 'Novex Industries',
    prevClose: 125000,
    lowerCircuit: 100000,
    upperCircuit: 150000,
  },
  {
    symbol: 'ORBL',
    name: 'Orbital Logistics',
    prevClose: 236000,
    lowerCircuit: 188800,
    upperCircuit: 283200,
  },
  {
    symbol: 'SOLR',
    name: 'Solar Ridge Energy',
    prevClose: 7290,
    lowerCircuit: 5835,
    upperCircuit: 8745,
  },
  {
    symbol: 'TRIQ',
    name: 'Triquetra Software',
    prevClose: 61020,
    lowerCircuit: 48820,
    upperCircuit: 73220,
  },
  {
    symbol: 'VEXA',
    name: 'Vexa Motors',
    prevClose: 152040,
    lowerCircuit: 121635,
    upperCircuit: 182445,
  },
  {
    symbol: 'ZENT',
    name: 'Zentra Power',
    prevClose: 48050,
    lowerCircuit: 38440,
    upperCircuit: 57660,
  },
] as const;

export type StockSymbol = (typeof instruments)[number]['symbol'];

export function instrument(symbol: StockSymbol) {
  return instruments.find((i) => i.symbol === symbol)!;
}
