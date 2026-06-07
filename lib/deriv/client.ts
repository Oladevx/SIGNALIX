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

const DERIV_APP_ID = process.env.NEXT_PUBLIC_DERIV_APP_ID || '1089';
const INITIAL_RECONNECT_DELAY = 1_000;
const MAX_RECONNECT_DELAY = 8_000;
const RECONNECT_BACKOFF_FACTOR = 2;
const HEARTBEAT_INTERVAL = 30_000;

export interface DerivInstrument {
  symbol: string;
  label: string;
  type: 'forex' | 'commodity' | 'synthetic';
}

export const DERIV_INSTRUMENTS: DerivInstrument[] = [
  { symbol: 'frxEURUSD', label: 'EUR/USD', type: 'forex' },
  { symbol: 'frxGBPUSD', label: 'GBP/USD', type: 'forex' },
  { symbol: 'frxXAUUSD', label: 'XAU/USD', type: 'commodity' },
  { symbol: 'R_10', label: 'Volatility 10', type: 'synthetic' },
  { symbol: 'R_25', label: 'Volatility 25', type: 'synthetic' },
  { symbol: 'R_50', label: 'Volatility 50', type: 'synthetic' },
  { symbol: 'R_75', label: 'Volatility 75', type: 'synthetic' },
  { symbol: 'R_100', label: 'Volatility 100', type: 'synthetic' },
  { symbol: '1HZ10V', label: 'Vol 10 (1s)', type: 'synthetic' },
  { symbol: '1HZ25V', label: 'Vol 25 (1s)', type: 'synthetic' },
  { symbol: '1HZ50V', label: 'Vol 50 (1s)', type: 'synthetic' },
  { symbol: '1HZ75V', label: 'Vol 75 (1s)', type: 'synthetic' },
  { symbol: '1HZ100V', label: 'Vol 100 (1s)', type: 'synthetic' },
  { symbol: 'BOOM300N', label: 'Boom 300', type: 'synthetic' },
  { symbol: 'BOOM500', label: 'Boom 500', type: 'synthetic' },
  { symbol: 'BOOM1000', label: 'Boom 1000', type: 'synthetic' },
  { symbol: 'CRASH300N', label: 'Crash 300', type: 'synthetic' },
  { symbol: 'CRASH500', label: 'Crash 500', type: 'synthetic' },
  { symbol: 'CRASH1000', label: 'Crash 1000', type: 'synthetic' },
  { symbol: 'RDBULL', label: 'Range Break 100', type: 'synthetic' },
  { symbol: 'RDBEAR', label: 'Range Break 200', type: 'synthetic' },
  { symbol: 'stpRNG', label: 'Step Index', type: 'synthetic' },
  { symbol: 'JD10', label: 'Jump 10', type: 'synthetic' },
  { symbol: 'JD25', label: 'Jump 25', type: 'synthetic' },
  { symbol: 'JD50', label: 'Jump 50', type: 'synthetic' },
  { symbol: 'JD75', label: 'Jump 75', type: 'synthetic' },
  { symbol: 'JD100', label: 'Jump 100', type: 'synthetic' },
];

interface PendingRequest<T = unknown> {
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class DerivClient {
  private ws: WebSocket | null = null;
  private publicWs: WebSocket | null = null;
  private publicConnectingPromise: Promise<WebSocket> | null = null;
  private reqId = 0;
  private pendingRequests = new Map<number, PendingRequest>();
  private subscriptions = new Map<string, string>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private shouldReconnect = true;
  private reconnectDelay = INITIAL_RECONNECT_DELAY;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isConnecting = false;
  private authorized = false;
  private authToken: string | null = null;

  public accountInfo: any = null;
  public accounts: any[] | null = null;
  public currentAccountId: string | null = null;

  public onTick: DerivClientCallbacks['onTick'] = undefined;
  public onCandle: DerivClientCallbacks['onCandle'] = undefined;
  public onBalance: DerivClientCallbacks['onBalance'] = undefined;
  public onError: DerivClientCallbacks['onError'] = undefined;
  public onOpen: DerivClientCallbacks['onOpen'] = undefined;
  public onClose: DerivClientCallbacks['onClose'] = undefined;
  public onAuthFailure: DerivClientCallbacks['onAuthFailure'] = undefined;

  private async fetchAccounts(token: string): Promise<any[]> {
    const response = await fetch('https://api.derivws.com/trading/v1/options/accounts', {
      method: 'GET',
      headers: {
        'Deriv-App-ID': DERIV_APP_ID,
        'Authorization': `Bearer ${token}`
      }
    });
    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody.errors?.[0]?.message || 'Failed to fetch accounts');
    }
    const result = await response.json();
    return result.data || [];
  }

  private async fetchOtpUrl(token: string, accountId: string): Promise<string> {
    const response = await fetch(`https://api.derivws.com/trading/v1/options/accounts/${accountId}/otp`, {
      method: 'POST',
      headers: {
        'Deriv-App-ID': DERIV_APP_ID,
        'Authorization': `Bearer ${token}`
      }
    });
    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody.errors?.[0]?.message || 'Failed to generate OTP');
    }
    const result = await response.json();
    if (!result.data?.url) throw new Error('No WebSocket URL in OTP response');
    return result.data.url;
  }

  private async ensurePublicConnected(): Promise<WebSocket> {
    if (this.publicWs && this.publicWs.readyState === WebSocket.OPEN) return this.publicWs;
    if (this.publicConnectingPromise) return this.publicConnectingPromise;

    const publicWsUrl = 'wss://api.derivws.com/trading/v1/options/ws/public';
    this.publicConnectingPromise = new Promise<WebSocket>((resolve, reject) => {
      try {
        const ws = new WebSocket(publicWsUrl);
        ws.onopen = () => {
          this.publicWs = ws;
          this.publicConnectingPromise = null;
          resolve(ws);
        };
        ws.onmessage = (event) => this.handleMessage(event);
        ws.onerror = () => {
          this.publicConnectingPromise = null;
          reject(new Error('Public WebSocket error'));
        };
        ws.onclose = () => {
          if (this.publicWs === ws) this.publicWs = null;
        };
      } catch (err) {
        this.publicConnectingPromise = null;
        reject(err);
      }
    });
    return this.publicConnectingPromise;
  }

  async connect(token?: string, accountId?: string): Promise<void> {
    if (token) this.authToken = token;
    const activeToken = this.authToken;
    if (!activeToken) throw new Error('No API token provided');

    if (this.ws?.readyState === WebSocket.OPEN) {
      if (!accountId || accountId === this.currentAccountId) return;
    }

    this.isConnecting = true;
    this.shouldReconnect = true;

    try {
      if (!this.accounts || token) {
        this.accounts = await this.fetchAccounts(activeToken);
      }
      if (!this.accounts || this.accounts.length === 0) throw new Error('No accounts');

      if (accountId) {
        this.currentAccountId = accountId;
      } else if (!this.currentAccountId) {
        const demo = this.accounts.find((a) => a.account_type === 'demo');
        const real = this.accounts.find((a) => a.account_type === 'real');
        this.currentAccountId = demo ? demo.account_id : (real ? real.account_id : this.accounts[0].account_id);
      }

      const activeId = this.currentAccountId;
      if (!activeId) throw new Error('No active account ID found');

      const account = this.accounts.find((a) => a.account_id === activeId);
      if (!account) throw new Error(`Account ${activeId} not found`);

      const wsUrl = await this.fetchOtpUrl(activeToken, activeId);

      if (this.ws) {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      }

      return new Promise<void>((resolve, reject) => {
        try {
          this.ws = new WebSocket(wsUrl);
        } catch (err) {
          this.isConnecting = false;
          reject(err);
          return;
        }

        this.ws.onopen = () => {
          this.isConnecting = false;
          this.reconnectDelay = INITIAL_RECONNECT_DELAY;
          this.startHeartbeat();
          this.authorized = true;
          this.accountInfo = {
            loginid: account.account_id,
            currency: account.currency,
            email: 'Connected via PAT',
            balance: parseFloat(account.balance),
            account_type: account.account_type,
          };
          this.onOpen?.();
          resolve();
        };

        this.ws.onmessage = (e) => this.handleMessage(e);
        this.ws.onerror = () => {
          this.isConnecting = false;
          this.onError?.({ code: 'WS_ERROR', message: 'WebSocket error' });
          reject(new Error('WebSocket error'));
        };
        this.ws.onclose = (e) => {
          this.isConnecting = false;
          this.stopHeartbeat();
          this.rejectAllPending('Connection closed');
          this.onClose?.({ code: e.code, reason: e.reason });
          this.scheduleReconnect();
        };
      });
    } catch (err: any) {
      this.isConnecting = false;
      this.authorized = false;
      this.accountInfo = null;
      this.onAuthFailure?.({
        code: err.code || 'CONNECT_FAILED',
        message: err.message || 'Connection failed',
      });
      throw err;
    }
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.authorized = false;
    this.authToken = null;
    this.accountInfo = null;
    this.accounts = null;
    this.currentAccountId = null;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
    this.rejectAllPending('Client disconnected');
    this.subscriptions.clear();

    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    if (this.publicWs) {
      this.publicWs.onclose = null;
      this.publicWs.close();
      this.publicWs = null;
    }
    this.publicConnectingPromise = null;
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  async authorize(token: string): Promise<DerivAuthorizeResponse> {
    if (this.authorized && this.accountInfo) {
      return {
        authorize: {
          balance: this.accountInfo.balance,
          country: 'US',
          currency: this.accountInfo.currency,
          email: this.accountInfo.email,
          fullname: 'Trading User',
          is_virtual: this.accountInfo.account_type === 'demo' ? 1 : 0,
          landing_company_fullname: 'Deriv',
          landing_company_name: 'deriv',
          loginid: this.accountInfo.loginid,
          user_id: 123456,
          account_list: (this.accounts || []).map((a) => ({
            currency: a.currency,
            is_disabled: 0,
            is_virtual: a.account_type === 'demo' ? 1 : 0,
            landing_company_name: 'deriv',
            loginid: a.account_id,
          })),
        }
      } as DerivAuthorizeResponse;
    }
    throw new Error('Client is not connected or authorized');
  }

  async subscribeTicks(symbol: string): Promise<string> {
    const response = await this.sendRequest<DerivWSMessage>({ ticks: symbol, subscribe: 1 }, 15_000, true);
    const subId = ((response as any).subscription?.id) ?? ((response as any).tick?.id) ?? '';
    if (subId) this.subscriptions.set(subId, symbol);
    return subId;
  }

  async subscribeCandles(symbol: string, granularity: Granularity): Promise<string> {
    const response = await this.sendRequest<DerivWSMessage>({
      ticks_history: symbol,
      adjust_start_time: 1,
      count: 1,
      end: 'latest',
      granularity,
      style: 'candles',
      subscribe: 1,
    }, 15_000, true);
    const subId = ((response as any).subscription?.id) ?? ((response as any).ohlc?.id) ?? '';
    if (subId) this.subscriptions.set(subId, symbol);
    return subId;
  }

  async unsubscribe(id: string): Promise<void> {
    if (!id) return;
    try {
      await this.sendRequest({ forget: id }, 15_000, true);
    } catch (err) {
      console.warn(`Failed to unsubscribe ${id}:`, err);
    }
    this.subscriptions.delete(id);
  }

  async unsubscribeAll(): Promise<void> {
    try {
      await this.sendRequest({ forget_all: ['ticks', 'candles'] }, 15_000, true);
    } catch (err) {
      console.warn('Failed to unsubscribeAll:', err);
    }
    this.subscriptions.clear();
  }

  async getCandles(symbol: string, granularity: Granularity, count = 2000): Promise<DerivCandle[]> {
    const response = await this.sendRequest<DerivCandlesResponse>({
      ticks_history: symbol,
      adjust_start_time: 1,
      count,
      end: 'latest',
      granularity,
      style: 'candles',
    }, 15_000, true);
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

  async buyContract(params: Record<string, unknown> | DerivBuyRequest): Promise<DerivBuyResponse> {
    return this.sendRequest<DerivBuyResponse>({ ...params });
  }

  async sellContract(id: string | number): Promise<DerivSellResponse> {
    return this.sendRequest<DerivSellResponse>({ sell: id, price: 0 });
  }

  async getOpenPositions(): Promise<any[]> {
    const response = await this.sendRequest<any>({
      portfolio: 1,
    });
    return response.portfolio?.contracts || [];
  }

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

  async buy(params: DerivBuyRequest): Promise<DerivBuyResponse> {
    return this.buyContract(params);
  }

  async sell(params: DerivSellRequest): Promise<DerivSellResponse> {
    return this.sellContract(params.sell);
  }

  async subscribeBalance(): Promise<string> {
    return this.getBalance();
  }

  private nextReqId(): number {
    this.reqId += 1;
    return this.reqId;
  }

  private async sendRequest<T = DerivWSMessage>(payload: Record<string, unknown>, timeoutMs = 15_000, isPublic = false): Promise<T> {
    const ws = isPublic ? await this.ensurePublicConnected() : this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('WebSocket is not connected');

    return new Promise<T>((resolve, reject) => {
      const id = this.nextReqId();
      const message = { ...payload, req_id: id };
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Request ${id} timed out`));
      }, timeoutMs);

      this.pendingRequests.set(id, { resolve: resolve as any, reject, timer });
      ws.send(JSON.stringify(message));
    });
  }

  private handleMessage(event: MessageEvent): void {
    let data: DerivWSMessage;
    try {
      data = JSON.parse(event.data as string) as DerivWSMessage;
    } catch {
      return;
    }

    if (data.req_id !== undefined) {
      const pending = this.pendingRequests.get(data.req_id);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingRequests.delete(data.req_id);
        if (data.error) {
          pending.reject(data.error);
          this.onError?.(data.error);
          return;
        }
        pending.resolve(data);
      }
    }

    if (data.error) {
      this.onError?.(data.error);
      return;
    }

    if (data.msg_type === 'tick') {
      const t = data.tick as Record<string, any>;
      if (t && this.onTick) {
        this.onTick({ symbol: t.symbol, epoch: t.epoch, quote: t.quote, ask: t.ask, bid: t.bid, id: t.id });
      }
    } else if (data.msg_type === 'ohlc') {
      const o = data.ohlc as Record<string, any>;
      if (o && this.onCandle) {
        this.onCandle({
          epoch: o.epoch,
          open: parseFloat(o.open),
          high: parseFloat(o.high),
          low: parseFloat(o.low),
          close: parseFloat(o.close),
          openTime: o.open_time ?? o.epoch,
          granularity: Number(o.granularity) as Granularity,
        });
      }
    } else if (data.msg_type === 'balance') {
      const b = data.balance as Record<string, any>;
      if (b && this.onBalance) {
        this.onBalance({ balance: b.balance, currency: b.currency, loginid: b.loginid, id: b.id });
      }
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ ping: 1 }));
      if (this.publicWs?.readyState === WebSocket.OPEN) this.publicWs.send(JSON.stringify({ ping: 1 }));
    }, HEARTBEAT_INTERVAL);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect) return;
    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.connect();
      } catch {}
    }, this.reconnectDelay);

    this.reconnectDelay = Math.min(this.reconnectDelay * RECONNECT_BACKOFF_FACTOR, MAX_RECONNECT_DELAY);
  }

  private rejectAllPending(reason: string): void {
    this.pendingRequests.forEach((pending) => {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    });
    this.pendingRequests.clear();
  }
}

let instance: DerivClient | null = null;
export function getDerivClient(): DerivClient {
  if (!instance) instance = new DerivClient();
  return instance;
}
