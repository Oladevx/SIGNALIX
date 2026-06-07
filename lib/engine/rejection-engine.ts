import { Candle, Signal } from '../strategies/types';
import { calculateConfluenceIQ, ConfluenceIQResult } from './confluence-iq';
import { findSwings, calculateMarketStructure, MarketStructure } from './indicators';
import { calculateTradeReadiness, TradeReadiness } from './readiness';
import { MultiTimeframeAnalysis } from './multi-timeframe';

export interface RejectionResult {
  setupId: string;
  strategy: string;
  type: 'BUY' | 'SELL';
  entry: number;
  tp: number;
  sl: number;
  rrRatio: number;
  score: number;
  isRejected: boolean;
  status: 'CONFIRMED' | 'REJECTED';
  grade: 'A+' | 'A' | 'B' | 'C' | 'REJECTED';
  rejectionReasons: string[];
  penalties: { factor: string; deduction: number; details: string }[];
  explanation: string;
  marketStructure: MarketStructure;
  timestamp: number;
  confluenceIQ?: ConfluenceIQResult;

  // Extended properties for Thorix Confluence IQ
  tradeReadinessScore?: number;
  tradeReadiness?: TradeReadiness;
  bullishMTFScore?: number;
  bearishMTFScore?: number;
  dominantMTFBias?: 'Bullish' | 'Bearish' | 'Neutral';
  confidenceSpread?: number;
  directionalConfidence?: 'Very High' | 'High' | 'Medium' | 'Low' | 'No Conviction';
  biasStrength?: 'VERY_WEAK' | 'WEAK' | 'MODERATE' | 'STRONG' | 'EXTREME';
  timeframesAgreeing?: number;
  agreementPercentage?: number;
  conflictZoneCount?: number;
  conflictLevel?: 'Low' | 'Medium' | 'High';
  mtfVerdict?: 'Trade' | 'Do Not Trade';
  marketRegime?: 'TRENDING' | 'RANGING' | 'EXPANDING' | 'CONTRACTING' | 'REVERSAL';
}

/**
 * Thorix Alpha - Trade Rejection Engine
 * Evaluates trade setups using the Thorix Confluence IQ Engine.
 * Outlines explainable scoring penalties/bonuses and grades.
 */
export function evaluateTradeSetup(
  setup: Signal,
  candles: Candle[],
  mtfConfluence?: MultiTimeframeAnalysis
): RejectionResult {
  const iqResult = calculateConfluenceIQ(setup, candles, mtfConfluence);

  const swings = findSwings(candles);
  const marketStructure = calculateMarketStructure(candles, swings);
  
  // Calculate trade readiness
  const readiness = calculateTradeReadiness(setup, candles);

  // Map Confluence IQ factors to the compatible penalties format
  const penalties: RejectionResult['penalties'] = [];
  for (const f of iqResult.factors) {
    let factorName = f.name;
    if (f.name === 'Break of Structure (BOS)') {
      factorName = 'BOS Confluence';
    } else if (f.name === 'Change of Character (CHOCH)') {
      factorName = 'CHOCH Confluence';
    }

    if (f.score > 0) {
      penalties.push({
        factor: factorName,
        deduction: -f.score,
        details: f.details,
      });
    } else {
      penalties.push({
        factor: `${factorName} Missing`,
        deduction: f.maxScore,
        details: f.details,
      });
    }
  }

  // Handle Risk-to-Reward mapping
  if (setup.rrRatio < 1.5) {
    penalties.push({
      factor: 'Poor RR Ratio',
      deduction: 100,
      details: `Risk-to-Reward ratio is ${setup.rrRatio.toFixed(2)}, falling below the absolute minimum of 1.5.`,
    });
  } else if (setup.rrRatio < 2.0) {
    penalties.push({
      factor: 'Moderate RR Ratio',
      deduction: 15,
      details: `Risk-to-Reward ratio is moderate (${setup.rrRatio.toFixed(2)}). Elite setups require R:R >= 2.0.`,
    });
  }

  return {
    setupId: setup.id,
    strategy: setup.strategy,
    type: setup.type,
    entry: setup.entry,
    tp: setup.tp,
    sl: setup.sl,
    rrRatio: setup.rrRatio,
    score: iqResult.score,
    isRejected: iqResult.isRejected,
    status: iqResult.isRejected ? 'REJECTED' : 'CONFIRMED',
    grade: iqResult.grade,
    rejectionReasons: iqResult.rejectionReasons,
    penalties,
    explanation: iqResult.explanation,
    marketStructure,
    timestamp: setup.timestamp,
    confluenceIQ: iqResult,
    
    // Trade Readiness
    tradeReadinessScore: readiness.score,
    tradeReadiness: readiness.state,

    // Overall MTF Confluence properties
    ...(mtfConfluence ? {
      bullishMTFScore: mtfConfluence.bullishMTFScore,
      bearishMTFScore: mtfConfluence.bearishMTFScore,
      dominantMTFBias: mtfConfluence.dominantMTFBias,
      confidenceSpread: mtfConfluence.confidenceSpread,
      directionalConfidence: mtfConfluence.directionalConfidence,
      biasStrength: mtfConfluence.biasStrength,
      timeframesAgreeing: mtfConfluence.timeframesAgreeing,
      agreementPercentage: mtfConfluence.agreementPercentage,
      conflictZoneCount: mtfConfluence.conflictZoneCount,
      conflictLevel: mtfConfluence.conflictLevel,
      mtfVerdict: mtfConfluence.mtfVerdict,
      marketRegime: mtfConfluence.marketRegime,
    } : {}),
  };
}

