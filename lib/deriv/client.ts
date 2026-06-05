// ---------------------------------------------------------------------------
// DerivClient — WebSocket client for the Deriv API
// ---------------------------------------------------------------------------

import type {
  Granularity,
  DerivTick,
  DerivCandle,
  DerivBalance,
  DerivBuyRequest,
  DerivSellRequest,
  DerivBuyResponse,
  DerivSellResponse,
  DerivAuthorizeResponse,
  DerivCandlesResponse,
  DerivClientCallbacks,
  DerivWSMessage,
} from './types';

// ── Constants ──────────────────────────────────────────────────────────────

const DERIV_WS_URL = 'wss://ws.binaryws.com/websockets/v3?app_id=1089';

const INITIAL_RECONNECT_DELAY = 1_000; // 1 s
const MAX_RECONNECT_DELAY = 8_000;     // 8 s (backoff caps at 1s, 2s, 4s, 8s)
const RECONNECT_BACKOFF_FACTOR = 2;
const HEARTBEAT_INTERVAL = 30_000;     // 30 s

// ── Deriv Instruments Registry ─────────────────────────────────────────────

export interface DerivInstrument {
  symbol: string;
  label: string;
  type: 'forex' | 'commodity' | 'synthetic';
}

export const DERIV_INSTRUMENTS: DerivInstrument[] = [
  { symbol: 'frxEURUSD',  label: 'EUR/USD',        type: 'forex' },
  { symbol: 'frxGBPUSD',  label: 'GBP/USD',        type: 'forex' },
  { symbol: 'frxXAUUSD',  label: 'XAU/USD',        type: 'commodity' },
  { symbol: 'R_75',       label: 'Volatility 75',  type: 'synthetic' },
  { symbol: 'R_100',      label: 'Volatility 100', type: 'synthetic' },
  { symbol: 'BOOM1000',   label: 'Boom 1000',      type: 'synthetic' },
  { symbol: 'BOOM500',    label: 'Boom 500',       type: 'synthetic' },
  { symbol: 'CRASH1000',  label: 'Crash 1000',     type: 'synthetic' },
  { symbol: 'CRASH500',   label: 'Crash 500',      type: 'synthetic' }
];

// ── Pending request tracker ────────────────────────────────────────────────

interface PendingRequest<T = unknown> {
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

// ── DerivClient class ──────────────────────────────────────────────────────

export class DerivClient {
  private ws: WebSocket | null = null;
  private reqId = 0;
  private pendingRequests = new Map<number, PendingRequest>();
  private subscriptions = new Map<string, string>(); // id → symbol
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  // Reconnect state
  private shouldReconnect = true;
  private reconnectDelay = INITIAL_RECONNECT_DELAY;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isConnecting = false;
  private authorized = false;
  private authToken: string | null = null;

  // Stored Account Info
  public accountInfo: any = null;

  // Callbacks
  public onTick: DerivClientCallbacks['onTick'] = undefined;
  public onCandle: DerivClientCallbacks['onCandle'] = undefined;
  public onBalance: DerivClientCallbacks['onBalance'] = undefined;
  public onError: DerivClientCallbacks['onError'] = undefined;
  public onOpen: DerivClientCallbacks['onOpen'] = undefined;
  public onClose: DerivClientCallbacks['onClose'] = undefined;
  public onAuthFailure: DerivClientCallbacks['onAuthFailure'] = undefined;

  // ── Connection management ──────────────────────────────────────────────

  /**
   * Opens a WebSocket connection to the Deriv API.
   * If a token is provided, it stores the token and automatically authorizes after opening.
   */
  connect(token?: string): Promise<void> {
    if (token) {
      this.authToken = token;
    }

    if (this.ws?.readyState === WebSocket.OPEN) {
      if (this.authToken && !this.authorized) {
        return this.authorize(this.authToken).then(() => {});
      }
      return Promise.resolve();
    }

    if (this.isConnecting) {
      return Promise.resolve();
    }

    this.isConnecting = true;
    this.shouldReconnect = true;

    return new Promise<void>((resolve, reject) => {
      try {
        this.ws = new WebSocket(DERIV_WS_URL);
      } catch (err) {
        this.isConnecting = false;
        reject(err);
        return;
      }

      this.ws.onopen = async () => {
        this.isConnecting = false;
        this.reconnectDelay = INITIAL_RECONNECT_DELAY;
        this.startHeartbeat();
        this.onOpen?.();

        if (this.authToken) {
          try {
            await this.authorize(this.authToken);
            resolve();
          } catch (err) {
            // Let the authorization error reject the promise
            reject(err);
          }
        } else {
          resolve();
        }
      };

      this.ws.onmessage = (event: MessageEvent) => {
        this.handleMessage(event);
      };

      this.ws.onerror = () => {
        this.isConnecting = false;
        const error = { code: 'WS_ERROR', message: 'WebSocket error' };
        this.onError?.(error);
        reject(new Error(error.message));
      };

      this.ws.onclose = (event: CloseEvent) => {
        this.isConnecting = false;
        this.stopHeartbeat();
        this.rejectAllPending('Connection closed');
        this.onClose?.({ code: event.code, reason: event.reason });
        this.scheduleReconnect();
      };
    });
  }

  /**
   * Gracefully disconnect and prevent auto-reconnect.
   */
  disconnect(): void {
    this.shouldReconnect = false;
    this.authorized = false;
    this.authToken = null;
    this.accountInfo = null;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.stopHeartbeat();
    this.rejectAllPending('Client disconnected');
    this.subscriptions.clear();

    if (this.ws) {
      this.ws.onclose = null; // prevent triggering reconnect
      this.ws.close();
      this.ws = null;
    }
  }

  /** Whether the underlying socket is open */
  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  // ── Authorization ──────────────────────────────────────────────────────

  /**
   * Authorize with a Deriv API token.
   * Sends { authorize: token }, stores account info on success,
   * triggers auth failure callbacks on error.
   */
  async authorize(token: string): Promise<DerivAuthorizeResponse> {
    try {
      const response = await this.sendRequest<DerivAuthorizeResponse>({
        authorize: token,
      });
      this.authorized = true;
      this.authToken = token;
      this.accountInfo = response.authorize;
      return response;
    } catch (err: any) {
      this.authorized = false;
      this.authToken = null;
      this.accountInfo = null;
      this.onAuthFailure?.({
        code: err.code || 'AUTH_FAILED',
        message: err.message || 'Authorization failed',
      });
      throw err;
    }
  }

  // ── Market Data ────────────────────────────────────────────────────────

  /**
   * Subscribe to real-time ticks for a symbol.
   */
  async subscribeTicks(symbol: string): Promise<string> {
    const response = await this.sendRequest<DerivWSMessage>({
      ticks: symbol,
      subscribe: 1,
    });

    const tick = response.tick as Record<string, unknown> | undefined;
    const subId = (tick?.id as string) ?? '';
    if (subId) {
      this.subscriptions.set(subId, symbol);
    }
    return subId;
  }

  /**
   * Subscribe to OHLC candle stream for a symbol.
   */
  async subscribeCandles(
    symbol: string,
    granularity: Granularity,
  ): Promise<string> {
    const response = await this.sendRequest<DerivWSMessage>({
      ticks_history: symbol,
      adjust_start_time: 1,
      count: 1,
      end: 'latest',
      granularity,
      style: 'candles',
      subscribe: 1,
    });

    const ohlc = response.ohlc as Record<string, unknown> | undefined;
    const subId = (ohlc?.id as string) ?? '';
    if (subId) {
      this.subscriptions.set(subId, symbol);
    }
    return subId;
  }

  /**
   * Unsubscribe from a subscription by id.
   */
  async unsubscribe(id: string): Promise<void> {
    await this.sendRequest({ forget: id });
    this.subscriptions.delete(id);
  }

  /**
   * Unsubscribe from all active subscriptions.
   */
  async unsubscribeAll(): Promise<void> {
    await this.sendRequest({ forget_all: ['ticks', 'candles'] });
    this.subscriptions.clear();
  }

  /**
   * Fetch historical OHLC candles.
   */
  async getCandles(
    symbol: string,
    granularity: Granularity,
    count: number = 100,
  ): Promise<DerivCandle[]> {
    const response = await this.sendRequest<DerivCandlesResponse>({
      ticks_history: symbol,
      adjust_start_time: 1,
      count,
      end: 'latest',
      granularity,
      style: 'candles',
    });

    if (!response.candles) return [];

    return response.candles.map((c) => ({
      epoch: c.epoch,
      open: parseFloat(c.open),
      high: parseFloat(c.high),
      low: parseFloat(c.low),
      close: parseFloat(c.close),
      openTime: c.open_time ?? c.epoch,
      granularity,
    }));
  }

  // ── Trading & Positions ────────────────────────────────────────────────

  /**
   * Execute a trade / buy contract.
   */
  async buyContract(params: Record<string, unknown> | DerivBuyRequest): Promise<DerivBuyResponse> {
    return this.sendRequest<DerivBuyResponse>({ ...params });
  }

  /**
   * Close a trade / sell contract.
   */
  async sellContract(id: string | number): Promise<DerivSellResponse> {
    return this.sendRequest<DerivSellResponse>({ sell: id, price: 0 });
  }

  /**
   * Fetch active/open contract positions.
   */
  async getOpenPositions(): Promise<any[]> {
    const response = await this.sendRequest<any>({
      portfolio: 1,
    });
    return response.portfolio?.contracts || [];
  }

  /**
   * Subscribe to real-time account balance updates.
   */
  async getBalance(): Promise<string> {
    const response = await this.sendRequest<DerivWSMessage>({
      balance: 1,
      subscribe: 1,
    });

    const bal = response.balance as Record<string, unknown> | undefined;
    const subId = (bal?.id as string) ?? '';
    if (subId) {
      this.subscriptions.set(subId, '__balance__');
    }
    return subId;
  }

  // ── Legacy Compatibility Aliases ───────────────────────────────────────

  async buy(params: DerivBuyRequest): Promise<DerivBuyResponse> {
    return this.buyContract(params);
  }

  async sell(params: DerivSellRequest): Promise<DerivSellResponse> {
    return this.sellContract(params.sell);
  }

  async subscribeBalance(): Promise<string> {
    return this.getBalance();
  }

  // ── Internal: send / receive ───────────────────────────────────────────

  private nextReqId(): number {
    this.reqId += 1;
    return this.reqId;
  }

  /**
   * Send a request and track the response via req_id.
   * Returns a promise that resolves with the parsed response or rejects on error / timeout.
   */
  private sendRequest<T = DerivWSMessage>(
    payload: Record<string, unknown>,
    timeoutMs: number = 15_000,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('WebSocket is not connected'));
        return;
      }

      const id = this.nextReqId();
      const message = { ...payload, req_id: id };

      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Request ${id} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingRequests.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });

      this.ws.send(JSON.stringify(message));
    });
  }

  /**
   * Central message handler — dispatches to pending requests or event callbacks.
   */
  private handleMessage(event: MessageEvent): void {
    let data: DerivWSMessage;

    try {
      data = JSON.parse(event.data as string) as DerivWSMessage;
    } catch {
      return;
    }

    // ── Resolve pending request ────────────────────────────────────────
    if (data.req_id !== undefined) {
      const pending = this.pendingRequests.get(data.req_id);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingRequests.delete(data.req_id);

        if (data.error) {
          pending.reject(data.error);
          this.onError?.(data.error);

          // If the request was authorize, trigger onAuthFailure
          const wasAuthorize = data.msg_type === 'authorize' || (data.echo_req && 'authorize' in data.echo_req);
          if (wasAuthorize) {
            this.authorized = false;
            this.authToken = null;
            this.accountInfo = null;
            this.onAuthFailure?.({
              code: data.error.code || 'AUTH_FAILED',
              message: data.error.message || 'Authorization failed',
            });
          }
          return;
        }

        pending.resolve(data);
        // Fall through so streaming updates also fire callbacks
      }
    }

    // ── Error (no req_id) ──────────────────────────────────────────────
    if (data.error) {
      this.onError?.(data.error);
      return;
    }

    // ── Handle auth message directly (for push updates or reconnects) ──
    if (data.msg_type === 'authorize') {
      const authData = data.authorize as Record<string, unknown>;
      if (authData) {
        this.authorized = true;
        this.accountInfo = authData;
      }
    }

    // ── Tick stream ────────────────────────────────────────────────────
    if (data.msg_type === 'tick') {
      const t = data.tick as Record<string, unknown>;
      if (t && this.onTick) {
        this.onTick({
          symbol: t.symbol as string,
          epoch: t.epoch as number,
          quote: t.quote as number,
          ask: t.ask as number | undefined,
          bid: t.bid as number | undefined,
          id: t.id as string,
        });
      }
    }

    // ── OHLC stream ────────────────────────────────────────────────────
    if (data.msg_type === 'ohlc') {
      const o = data.ohlc as Record<string, unknown>;
      if (o && this.onCandle) {
        this.onCandle({
          epoch: o.epoch as number,
          open: parseFloat(o.open as string),
          high: parseFloat(o.high as string),
          low: parseFloat(o.low as string),
          close: parseFloat(o.close as string),
          openTime: (o.open_time as number) ?? (o.epoch as number),
          granularity: Number(o.granularity) as Granularity,
        });
      }
    }

    // ── Balance stream ─────────────────────────────────────────────────
    if (data.msg_type === 'balance') {
      const b = data.balance as Record<string, unknown>;
      if (b && this.onBalance) {
        this.onBalance({
          balance: b.balance as number,
          currency: b.currency as string,
          loginid: b.loginid as string,
          id: b.id as string | undefined,
        });
      }
    }
  }

  // ── Internal: heartbeat ────────────────────────────────────────────────

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ ping: 1 }));
      }
    }, HEARTBEAT_INTERVAL);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  // ── Internal: reconnect logic ──────────────────────────────────────────

  private scheduleReconnect(): void {
    if (!this.shouldReconnect) return;

    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.connect();
      } catch {
        // Will be re-scheduled by the onclose handler if it fails
      }
    }, this.reconnectDelay);

    // Exponential backoff capped at MAX_RECONNECT_DELAY
    this.reconnectDelay = Math.min(
      this.reconnectDelay * RECONNECT_BACKOFF_FACTOR,
      MAX_RECONNECT_DELAY,
    );
  }

  // ── Internal: cleanup ──────────────────────────────────────────────────

  private rejectAllPending(reason: string): void {
    this.pendingRequests.forEach((pending, id) => {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
      this.pendingRequests.delete(id);
    });
  }
}

// ── Singleton accessor ─────────────────────────────────────────────────────

let instance: DerivClient | null = null;

/**
 * Returns a singleton DerivClient instance.
 * Safe to call multiple times — always returns the same client.
 */
export function getDerivClient(): DerivClient {
  if (!instance) {
    instance = new DerivClient();
  }
  return instance;
}
