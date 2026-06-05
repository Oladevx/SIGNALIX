'use client';

import React, { useState, useEffect } from 'react';
import { Settings, Eye, EyeOff, CheckCircle, AlertTriangle, LogOut, X, Wifi, ShieldAlert } from 'lucide-react';
import { useTradingStore } from '@/store/trading-store';
import { getDerivClient } from '@/lib/deriv/client';
import { createClient } from '@/lib/supabase';

export interface BrokerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function BrokerModal({ isOpen, onClose }: BrokerModalProps) {
  const { isConnected, balance, userId, setConnected, setBalance } = useTradingStore();
  const [tokenInput, setTokenInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [accountInfo, setAccountInfo] = useState<any>(null);

  // Sync account info when connected
  useEffect(() => {
    if (isConnected) {
      const client = getDerivClient();
      setAccountInfo(client.accountInfo);
    } else {
      setAccountInfo(null);
    }
  }, [isConnected]);

  // Load existing token from Supabase profiles on mount if user is logged in
  useEffect(() => {
    const fetchExistingToken = async () => {
      if (!userId) return;
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from('profiles')
          .select('deriv_token')
          .eq('user_id', userId)
          .maybeSingle();

        if (data?.deriv_token) {
          setTokenInput(data.deriv_token);
        }
      } catch (err) {
        console.error('[BrokerModal] Failed to fetch token:', err);
      }
    };
    if (isOpen) {
      fetchExistingToken();
    }
  }, [isOpen, userId]);

  if (!isOpen) return null;

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanToken = tokenInput.trim();
    if (!cleanToken) return;

    setLoading(true);
    setError('');

    try {
      const client = getDerivClient();

      // Setup connection callbacks
      client.onOpen = () => setConnected(true);
      client.onClose = () => {
        setConnected(false);
        setBalance(null);
      };
      client.onAuthFailure = async () => {
        if (userId) {
          const supabase = createClient();
          await supabase
            .from('profiles')
            .update({ deriv_token: null })
            .eq('user_id', userId);
        }
        setConnected(false);
        setBalance(null);
        setError('Authorization failed upstream. The token may be invalid or expired.');
      };
      client.onBalance = (bal) => {
        setBalance(bal.balance);
      };

      // Connect and authorize
      await client.connect(cleanToken);
      const authResponse = await client.authorize(cleanToken);
      setAccountInfo(authResponse.authorize);

      // Save token to Supabase profiles
      if (userId) {
        const supabase = createClient();
        const { error: upsertError } = await supabase
          .from('profiles')
          .upsert(
            { user_id: userId, deriv_token: cleanToken },
            { onConflict: 'user_id' }
          );

        if (upsertError) {
          console.error('[BrokerModal] Supabase save error:', upsertError.message);
        }
      }

      // Start balance subscription stream
      await client.getBalance();
      
      setError('');
      onClose(); // Automatically close modal on successful connection
    } catch (err: any) {
      console.error('[BrokerModal] Connection error:', err);
      setError(err.message || 'Authorization failed. Check token permissions or network state.');
      setConnected(false);
      setBalance(null);
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    try {
      const client = getDerivClient();
      client.disconnect();

      if (userId) {
        const supabase = createClient();
        await supabase
          .from('profiles')
          .update({ deriv_token: null })
          .eq('user_id', userId);
      }

      setConnected(false);
      setBalance(null);
      setTokenInput('');
      setAccountInfo(null);
    } catch (err: any) {
      console.error('[BrokerModal] Disconnect error:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in">
      <div
        className="w-full max-w-md p-6 rounded-xl border border-[rgba(0,229,255,0.25)] shadow-2xl relative overflow-hidden"
        style={{
          background: 'rgba(10, 26, 36, 0.98)',
          boxShadow: '0 0 50px rgba(0, 229, 255, 0.15)',
        }}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between mb-4 border-b border-[#0a1a24] pb-3">
          <div className="flex items-center gap-2">
            <Settings size={18} className="text-[#00E5FF] animate-spin-slow" />
            <h3 className="font-[Rajdhani,sans-serif] text-lg font-bold text-white uppercase tracking-wider">
              Broker Configuration
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-white transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {isConnected && accountInfo ? (
          /* ----- CONNECTED STATE ----- */
          <div className="space-y-4">
            <div className="rounded-lg bg-[#00c87a]/10 border border-[#00c87a]/30 p-3 text-center">
              <CheckCircle size={32} className="text-[#00c87a] mx-auto mb-2" />
              <h4 className="font-bold text-white text-sm mb-1 uppercase tracking-wider">Connection Active</h4>
              <p className="text-[11px] text-[#00c87a] font-mono flex items-center justify-center gap-1">
                <Wifi size={12} className="animate-pulse" /> Authorized with Deriv API
              </p>
            </div>

            <div className="space-y-1.5 text-xs font-mono bg-black/40 p-3 rounded border border-white/5">
              <div className="flex justify-between">
                <span className="text-gray-500">Account ID:</span>
                <span className="text-white font-bold">{accountInfo.loginid}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Email:</span>
                <span className="text-white/80">{accountInfo.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Currency:</span>
                <span className="text-white">{accountInfo.currency}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 font-semibold">Live Balance:</span>
                <span className="text-[#00ff96] font-bold">
                  {balance !== null ? `$${balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-[Rajdhani,sans-serif] font-bold text-white/60 hover:text-white uppercase tracking-wider transition-colors"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={loading}
                className="px-5 py-2 bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-[#ff3d5a] rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-all flex items-center gap-1.5"
              >
                <LogOut size={13} />
                {loading ? 'Disconnecting...' : 'Disconnect'}
              </button>
            </div>
          </div>
        ) : (
          /* ----- DISCONNECTED / INPUT FORM STATE ----- */
          <form onSubmit={handleConnect} className="space-y-4">
            {/* Instructions */}
            <div className="bg-white/2 border border-white/5 rounded-lg p-3 text-xs leading-relaxed text-white/70">
              <p className="mb-1 font-bold text-[#00E5FF] flex items-center gap-1">
                <ShieldAlert size={12} /> API Token Required
              </p>
              Please retrieve your token from your Deriv terminal settings:
              <a
                href="https://app.deriv.com/account/api-token"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#00E5FF] underline font-mono ml-1 hover:text-[#00E5FF]/80 break-all"
              >
                app.deriv.com/account/api-token
              </a>
              <p className="mt-1.5 text-gray-500 text-[10.5px]">
                Note: Both <strong className="text-white/60">Read</strong> and <strong className="text-white/60">Trade</strong> permissions checkboxes are required to query balances and launch positions.
              </p>
            </div>

            {/* Error Message */}
            {error && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/30 p-2 text-xs text-[#ff3d5a] font-mono flex items-start gap-1.5">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Token Input */}
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-[#00E5FF]/60 mb-1.5 font-mono">
                Deriv API Token
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Paste your token here..."
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  required
                  disabled={loading}
                  className="w-full bg-white/2 border border-white/10 rounded pl-3 pr-10 py-2 text-sm text-white font-mono outline-none focus:border-[#00E5FF] transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white transition-colors"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {/* Submit buttons */}
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="px-4 py-2 text-xs font-[Rajdhani,sans-serif] font-bold text-white/60 hover:text-white uppercase tracking-wider transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !tokenInput.trim()}
                className="px-5 py-2 bg-[#00E5FF] text-[#040c14] rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider hover:bg-[#00E5FF]/85 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                style={{ boxShadow: '0 0 15px rgba(0, 229, 255, 0.2)' }}
              >
                {loading ? 'Authorizing...' : 'Save & Connect'}
              </button>
            </div>
          </form>
        )}
      </div>
      
      <style jsx>{`
        .animate-spin-slow {
          animation: spin 6s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
