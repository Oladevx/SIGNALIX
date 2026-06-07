'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Terminal as TerminalIcon, CornerDownLeft } from 'lucide-react';
import { useTradingStore } from '@/store/trading-store';
import { getDerivClient, DERIV_INSTRUMENTS } from '@/lib/deriv/client';

export interface CliTerminalProps {
  onExecuteTrade: (direction: 'BUY' | 'SELL', stake: number, duration: string) => void;
  onRunAiAnalysis: () => void;
}

export default function CliTerminal({ onExecuteTrade, onRunAiAnalysis }: CliTerminalProps) {
  const { 
    activeInstrument, 
    activeTimeframe, 
    balance, 
    isConnected,
    setActiveInstrument,
    setActiveTimeframe,
    signals
  } = useTradingStore();

  const [input, setInput] = useState('');
  const [history, setHistory] = useState<Array<{ text: string; type: 'cmd' | 'output' | 'error' | 'success' }>>([
    { text: 'SIGNALIX HUD INTERACTIVE TERMINAL v2.4.0', type: 'output' },
    { text: 'Type "help" for a list of available commands.', type: 'output' },
    { text: 'System status: ONLINE. Connection to Deriv: ' + (isConnected ? 'ACTIVE' : 'OFFLINE'), type: isConnected ? 'success' : 'error' },
  ]);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const terminalEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history]);

  const focusInput = () => {
    inputRef.current?.focus();
  };

  const playTypeSound = () => {
    if (typeof window === 'undefined') return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800 + Math.random() * 400, ctx.currentTime);
      gain.gain.setValueAtTime(0.015, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    } catch (e) {}
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    playTypeSound();
    
    if (e.key === 'Enter') {
      const trimmed = input.trim();
      if (!trimmed) return;

      const newHistory = [...history, { text: `> ${trimmed}`, type: 'cmd' as const }];
      setHistory(newHistory);
      setCmdHistory([...cmdHistory, trimmed]);
      setHistoryIndex(-1);
      setInput('');

      processCommand(trimmed, newHistory);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const nextIndex = historyIndex === -1 ? cmdHistory.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIndex);
      setInput(cmdHistory[nextIndex]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex === -1) return;
      if (historyIndex === cmdHistory.length - 1) {
        setHistoryIndex(-1);
        setInput('');
      } else {
        const nextIndex = historyIndex + 1;
        setHistoryIndex(nextIndex);
        setInput(cmdHistory[nextIndex]);
      }
    }
  };

  const processCommand = (cmdStr: string, currentHist: typeof history) => {
    const parts = cmdStr.split(' ');
    const command = parts[0].toLowerCase();
    const args = parts.slice(1);

    const print = (text: string, type: 'output' | 'error' | 'success' = 'output') => {
      setHistory([...currentHist, { text, type }]);
    };

    switch (command) {
      case 'help':
        setHistory([
          ...currentHist,
          { text: 'AVAILABLE COMMANDS:', type: 'output' },
          { text: '  help                        Display this menu.', type: 'output' },
          { text: '  clear                       Clear terminal screen.', type: 'output' },
          { text: '  balance                     Display current account balance.', type: 'output' },
          { text: '  asset <symbol>              Switch active asset (e.g. asset R_100, asset frxEURUSD).', type: 'output' },
          { text: '  tf <timeframe>              Change chart timeframe (e.g. tf 5m, tf 1h).', type: 'output' },
          { text: '  buy <stake> [duration]      Execute CALL option (default duration: 1m).', type: 'output' },
          { text: '  sell <stake> [duration]     Execute PUT option (default duration: 1m).', type: 'output' },
          { text: '  positions                   List current active positions from Deriv.', type: 'output' },
          { text: '  signals                     Show last generated trading signals.', type: 'output' },
          { text: '  ai                          Trigger AI market structure analysis.', type: 'output' },
        ]);
        break;
      
      case 'clear':
        setHistory([]);
        break;

      case 'balance':
        if (!isConnected) {
          print('Error: Offline. Connect to Deriv broker first.', 'error');
        } else {
          print(`Current Balance: $${balance !== null ? balance.toFixed(2) : '0.00'} USD`, 'success');
        }
        break;

      case 'asset':
        if (args.length === 0) {
          print('Error: Missing symbol parameter. Usage: asset <symbol>', 'error');
          break;
        }
        const sym = args[0];
        const inst = DERIV_INSTRUMENTS.find(i => i.symbol.toLowerCase() === sym.toLowerCase() || i.label.toLowerCase().includes(sym.toLowerCase()));
        if (inst) {
          setActiveInstrument(inst.symbol);
          print(`Switched active asset to: ${inst.label} [${inst.symbol}]`, 'success');
        } else {
          print(`Error: Asset "${sym}" not found. Valid: R_75, R_100, BOOM1000, CRASH1000, frxEURUSD, frxGBPUSD`, 'error');
        }
        break;

      case 'tf':
        if (args.length === 0) {
          print('Error: Missing timeframe parameter. Usage: tf <1m|5m|15m|1h|4h|1D>', 'error');
          break;
        }
        const tf = args[0].toLowerCase();
        const validTfs = ['1m', '5m', '15m', '1h', '4h', '1D', '1d'];
        if (validTfs.includes(tf)) {
          const formatted = tf === '1d' ? '1D' : tf;
          setActiveTimeframe(formatted);
          print(`Switched timeframe to: ${formatted}`, 'success');
        } else {
          print(`Error: Invalid timeframe "${tf}". Allowed: 1m, 5m, 15m, 1h, 4h, 1D`, 'error');
        }
        break;

      case 'buy':
      case 'sell':
        if (!isConnected) {
          print('Error: Offline. Connect to Deriv broker first.', 'error');
          break;
        }
        if (args.length === 0) {
          print(`Error: Missing stake parameter. Usage: ${command} <stake> [duration]`, 'error');
          break;
        }
        const stake = parseFloat(args[0]);
        if (isNaN(stake) || stake <= 0) {
          print('Error: Stake must be a positive number.', 'error');
          break;
        }
        const duration = args[1] || '1m';
        print(`Triggering execution: ${command.toUpperCase()} stake $${stake} duration ${duration}...`, 'output');
        onExecuteTrade(command.toUpperCase() as 'BUY' | 'SELL', stake, duration);
        break;

      case 'positions':
        if (!isConnected) {
          print('Error: Offline. Connect to Deriv broker first.', 'error');
          break;
        }
        const client = getDerivClient();
        client.getOpenPositions().then((posList) => {
          if (posList.length === 0) {
            print('No active positions currently.', 'output');
          } else {
            setHistory([
              ...currentHist,
              { text: `ACTIVE POSITIONS (${posList.length}):`, type: 'output' },
              ...posList.map((p: any) => ({
                text: `ID: ${p.contract_id} | ${p.symbol} | ${p.contract_type} | Stake: $${p.amount} | Profit: $${Number(p.profit || 0).toFixed(2)}`,
                type: Number(p.profit || 0) >= 0 ? ('success' as const) : ('error' as const)
              }))
            ]);
          }
        }).catch(err => {
          print(`Error loading positions: ${err.message || err}`, 'error');
        });
        break;

      case 'signals':
        if (signals.length === 0) {
          print('No signals recorded yet.', 'output');
        } else {
          setHistory([
            ...currentHist,
            { text: `RECENT SIGNALS (${Math.min(5, signals.length)} shown):`, type: 'output' },
            ...signals.slice(0, 5).map((s: any) => ({
              text: `[${new Date(s.time * 1000).toLocaleTimeString()}] ${s.type} on ${s.instrument} via ${s.strategy} (Score: ${s.confluenceScore}/100)`,
              type: s.type === 'BUY' ? ('success' as const) : ('error' as const)
            }))
          ]);
        }
        break;

      case 'ai':
        print('Requesting AI market intelligence briefing...', 'output');
        onRunAiAnalysis();
        break;

      default:
        print(`Command not recognized: "${command}". Type "help" for a list of available commands.`, 'error');
        break;
    }
  };

  return (
    <div 
      className="h-full flex flex-col font-mono text-xs select-text overflow-hidden rounded-lg border border-white/5 bg-[#03030b]"
      onClick={focusInput}
    >
      {/* Terminal Titlebar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#070714] border-b border-white/5 select-none shrink-0">
        <div className="flex items-center gap-1.5 text-gray-400">
          <TerminalIcon size={12} className="text-[#00f0ff]" />
          <span className="text-[10px] uppercase font-bold tracking-wider">HUD System Shell</span>
        </div>
        <span className="text-[9px] text-[#00f0ff]/50">tty/1</span>
      </div>

      {/* Screen Log */}
      <div className="flex-1 p-3 overflow-y-auto space-y-1.5 custom-scrollbar min-h-0 select-text selection:bg-[#00f0ff]/30">
        {history.map((h, i) => (
          <div 
            key={i} 
            className="leading-relaxed"
            style={{
              color: h.type === 'cmd' 
                ? '#ffffff' 
                : h.type === 'error' 
                ? '#ef4444' 
                : h.type === 'success' 
                ? '#10b981' 
                : '#9ca3af',
              textShadow: h.type === 'success' 
                ? '0 0 4px rgba(16, 185, 129, 0.2)' 
                : h.type === 'error' 
                ? '0 0 4px rgba(239, 68, 68, 0.2)' 
                : 'none'
            }}
          >
            {h.text}
          </div>
        ))}
        <div ref={terminalEndRef} />
      </div>

      {/* Input Line */}
      <div className="flex items-center gap-2 px-3 py-2 bg-[#050512] border-t border-white/5 shrink-0 select-none">
        <span className="text-[#00f0ff] font-bold select-none">&gt;</span>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder='Type command (e.g. "help")...'
          className="flex-1 bg-transparent border-none outline-none font-mono text-xs text-white placeholder-[#00f0ff]/20"
          autoComplete="off"
          autoCapitalize="off"
        />
        <CornerDownLeft size={10} className="text-[#00f0ff]/30" />
      </div>
    </div>
  );
}
