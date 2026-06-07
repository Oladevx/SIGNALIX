// ---------------------------------------------------------------------------
// Deriv WebSocket API – TypeScript type definitions
// ---------------------------------------------------------------------------

/** Supported candle granularities (in seconds) */
export type Granularity =
  | 60
  | 120
  | 300
  | 900
  | 1800
  | 3600
  | 7200
  | 14400
  | 28800
  | 86400;

/** Human-readable timeframe labels mapped to granularity values */
export const TIMEFRAME_MAP: Record<string, Granularity> = {
  '1m': 60,
  '2m': 120,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  '8h': 28800,
  '1d': 86400,
};

// ── Tick ────────────────────────────────────────────────────────────────────

export interface DerivTick {
  symbol: string;
  epoch: number;
  quote: number;
  ask?: number;
  bid?: number;
  id: string; // subscription id
}

// ── Candle / OHLC ──────────────────────────────────────────────────────────

export interface DerivCandle {
  epoch: number;
  open: number;
  high: number;
  low: number;
  close: number;
  openTime: number;
  granularity: Granularity;
}

// ── Balance ────────────────────────────────────────────────────────────────

export interface DerivBalance {
  balance: number;
  currency: string;
  loginid: string;
  id?: string; // subscription id
}

// ── Trading ────────────────────────────────────────────────────────────────

export interface DerivBuyRequest {
  /** The proposal / contract id to buy */
  buy: string;
  /** Stake amount */
  price: number;
}

export interface DerivSellRequest {
  /** Contract id to sell */
  sell: string;
  /** Minimum acceptable sell price (0 = market) */
  price: number;
}

export interface DerivBuyResponse {
  buy: {
    contract_id: number;
    longcode: string;
    balance_after: number;
    buy_price: number;
    purchase_time: number;
    start_time: number;
    transaction_id: number;
    shortcode: string;
    payout: number;
  };
}

export interface DerivSellResponse {
  sell: {
    balance_after: number;
    contract_id: number;
    reference_id: number;
    sold_for: number;
    transaction_id: number;
  };
}

// ── Authorize ──────────────────────────────────────────────────────────────

export interface DerivAuthorizeResponse {
  authorize: {
    balance: number;
    country: string;
    currency: string;
    email: string;
    fullname: string;
    is_virtual: number;
    landing_company_fullname: string;
    landing_company_name: string;
    loginid: string;
    user_id: number;
    account_list: Array<{
      currency: string;
      is_disabled: number;
      is_virtual: number;
      landing_company_name: string;
      loginid: string;
    }>;
  };
}

// ── Candles History ────────────────────────────────────────────────────────

export interface DerivCandlesResponse {
  candles: Array<{
    close: string;
    epoch: number;
    high: string;
    low: string;
    open: string;
    open_time?: number;
  }>;
}

// ── Generic envelope coming from the WS ────────────────────────────────────

export interface DerivWSMessage {
  msg_type: string;
  req_id?: number;
  echo_req?: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
  };
  [key: string]: unknown;
}

// ── Callback map ───────────────────────────────────────────────────────────

export interface DerivClientCallbacks {
  onTick?: (tick: DerivTick) => void;
  onCandle?: (candle: DerivCandle) => void;
  onBalance?: (balance: DerivBalance) => void;
  onError?: (error: { code: string; message: string }) => void;
  onOpen?: () => void;
  onClose?: (event: { code: number; reason: string }) => void;
  onAuthFailure?: (error: { code: string; message: string; status?: number }) => void;
}
