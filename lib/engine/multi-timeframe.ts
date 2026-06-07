import { Candle } from '../strategies/types';
import { detectSwings, labelSwings, calculateStructureStrength } from './market-structure';
import { calculateVolatilityIntelligence } from './volatility-intelligence';
import {
  STRONG_CONVICTION_SPREAD,
  WEAK_CONVICTION_SPREAD,
  CONFIDENCE_VERY_HIGH_MIN,
  CONFIDENCE_HIGH_MIN,
  CONFIDENCE_MEDIUM_MIN,
  CONFIDENCE_LOW_MIN,
  CONFLICT_LOW_GAP,
  CONFLICT_MEDIUM_GAP,
  BIAS_EXTREME_MIN,
  BIAS_STRONG_MIN,
  BIAS_MODERATE_MIN,
  BIAS_WEAK_MIN,
} from '../../thorix.config';

export type TimeframeState = 'BULLISH' | 'BEARISH' | 'PULLBACK' | 'REVERSAL' | 'CONSOLIDATING';

export interface TimeframeDetail {
  timeframe: string;
  rawTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  state: TimeframeState;
  weight: number;
  bullishScore: number;
  bearishScore: number;
  bias: 'Bullish' | 'Bearish' | 'Neutral';
}

export interface ConflictZone {
  description: string;
  timeframe: string;
  bullishScore: number;
  bearishScore: number;
  gap: number;
  conflictLevel: 'Low' | 'Medium' | 'High';
}

export interface MultiTimeframeAnalysis {
  alignmentScore: number; // 0 - 100
  dominantTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  timeframeStates: Record<string, TimeframeDetail>;
  conflictZones: ConflictZone[];
  explanation: string;
  bullishMTFScore: number;
  bearishMTFScore: number;
  dominantMTFBias: 'Bullish' | 'Bearish' | 'Neutral';
  confidenceSpread: number;
  directionalConfidence: 'Very High' | 'High' | 'Medium' | 'Low' | 'No Conviction';
  biasStrength: 'VERY_WEAK' | 'WEAK' | 'MODERATE' | 'STRONG' | 'EXTREME';
  timeframesAgreeing: number;
  agreementPercentage: number;
  conflictZoneCount: number;
  conflictLevel: 'Low' | 'Medium' | 'High';
  mtfVerdict: 'Trade' | 'Do Not Trade';
  marketRegime: 'TRENDING' | 'RANGING' | 'EXPANDING' | 'CONTRACTING' | 'REVERSAL';
}

const TIMEFRAME_WEIGHTS: Record<string, number> = {
  '1d': 30,
  '4h': 25,
  '1h': 20,
  '15m': 15,
  '5m': 10,
};

/**
 * Multi-Timeframe Confluence Engine
 * Analyzes structure and trend agreement across Daily, 4H, 1H, 15M, and 5M timeframes.
 * Outputs an Alignment Score, dominant trend bias, dual bullish/bearish scores, regimes, and conflict zones.
 */
export function calculateMultiTimeframeConfluence(mtfData: Record<string, Candle[]>): MultiTimeframeAnalysis {
  const timeframes = ['1d', '4h', '1h', '15m', '5m'];
  const timeframeStates: Record<string, TimeframeDetail> = {};
  
  let bullishMTFScore = 0;
  let bearishMTFScore = 0;

  // 1. Calculate timeframe-specific dual-scoring and biases
  for (const tf of timeframes) {
    const candles = mtfData[tf] || mtfData[tf.toLowerCase()] || mtfData[tf.toUpperCase()] || [];
    const weight = TIMEFRAME_WEIGHTS[tf];

    let bullishScore = 0;
    let bearishScore = 0;
    let bias: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';

    if (candles.length >= 20) {
      const rawSwings = detectSwings(candles, 2, 2);
      const swings = labelSwings(rawSwings);
      bullishScore = calculateStructureStrength(candles, swings, 'BULLISH');
      bearishScore = calculateStructureStrength(candles, swings, 'BEARISH');

      if (bullishScore - bearishScore >= WEAK_CONVICTION_SPREAD) {
        bias = 'Bullish';
      } else if (bearishScore - bullishScore >= WEAK_CONVICTION_SPREAD) {
        bias = 'Bearish';
      }
    }

    bullishMTFScore += weight * (bullishScore / 100);
    bearishMTFScore += weight * (bearishScore / 100);

    timeframeStates[tf] = {
      timeframe: tf,
      rawTrend: bias.toUpperCase() as 'BULLISH' | 'BEARISH' | 'NEUTRAL',
      state: 'CONSOLIDATING', // Temporary, will classify state in step 3
      weight,
      bullishScore,
      bearishScore,
      bias,
    };
  }

  // Round overall MTF scores
  bullishMTFScore = Math.round(bullishMTFScore);
  bearishMTFScore = Math.round(bearishMTFScore);
  const confidenceSpread = Math.abs(bullishMTFScore - bearishMTFScore);

  // 2. Establish dominant macro bias (Daily sets macro, 4H fallback, etc.)
  let dominantMTFBias: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  if (timeframeStates['1d'].bias !== 'Neutral') {
    dominantMTFBias = timeframeStates['1d'].bias;
  } else if (timeframeStates['4h'].bias !== 'Neutral') {
    dominantMTFBias = timeframeStates['4h'].bias;
  } else if (timeframeStates['1h'].bias !== 'Neutral') {
    dominantMTFBias = timeframeStates['1h'].bias;
  }

  const dominantTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = dominantMTFBias.toUpperCase() as 'BULLISH' | 'BEARISH' | 'NEUTRAL';

  // 3. Classify state of each timeframe and apply reversal bonuses
  let reversalBonus = 0;
  for (const tf of timeframes) {
    const raw = timeframeStates[tf].bias.toUpperCase();
    let state: TimeframeState = 'CONSOLIDATING';

    if (dominantTrend === 'BULLISH') {
      if (raw === 'BULLISH') {
        // Is it a reversal? If immediate higher timeframe is BEARISH
        const isReversal =
          (tf === '15m' && timeframeStates['1h'].bias === 'Bearish') ||
          (tf === '5m' && timeframeStates['15m'].bias === 'Bearish');
        
        if (isReversal) {
          state = 'REVERSAL';
          reversalBonus += 8; // Award early reversal entry confluence bonus
        } else {
          state = 'BULLISH';
        }
      } else if (raw === 'BEARISH') {
        state = 'PULLBACK';
      } else {
        state = 'CONSOLIDATING';
      }
    } else if (dominantTrend === 'BEARISH') {
      if (raw === 'BEARISH') {
        // Bearish reversal? If immediate higher timeframe is BULLISH
        const isReversal =
          (tf === '15m' && timeframeStates['1h'].bias === 'Bullish') ||
          (tf === '5m' && timeframeStates['15m'].bias === 'Bullish');
        
        if (isReversal) {
          state = 'REVERSAL';
          reversalBonus += 8;
        } else {
          state = 'BEARISH';
        }
      } else if (raw === 'BULLISH') {
        state = 'PULLBACK';
      } else {
        state = 'CONSOLIDATING';
      }
    } else {
      // Default mapping when dominant is neutral
      state = raw === 'BULLISH' ? 'BULLISH' : raw === 'BEARISH' ? 'BEARISH' : 'CONSOLIDATING';
    }

    timeframeStates[tf].state = state;
  }

  // 4. Calculate Alignment Score
  let baseScore = 0;
  if (dominantTrend !== 'NEUTRAL') {
    for (const tf of timeframes) {
      const stateObj = timeframeStates[tf];
      if (stateObj.state === dominantTrend || stateObj.state === 'REVERSAL') {
        baseScore += stateObj.weight;
      }
    }
  } else {
    // If neutral, score is average of raw trends
    let count = 0;
    for (const tf of timeframes) {
      if (timeframeStates[tf].bias !== 'Neutral') count++;
    }
    baseScore = (count / timeframes.length) * 50; // Max 50% if macro is neutral
  }

  const alignmentScore = Math.min(100, Math.max(0, Math.round(baseScore + reversalBonus)));

  // 5. Extract and Quantify Conflict Zones
  const conflictZones: ConflictZone[] = [];
  if (dominantTrend !== 'NEUTRAL') {
    // Check Daily vs 4H mismatch
    if (
      timeframeStates['1d'].bias !== 'Neutral' &&
      timeframeStates['4h'].bias !== 'Neutral' &&
      timeframeStates['1d'].bias !== timeframeStates['4h'].bias
    ) {
      const gap = Math.abs(timeframeStates['1d'].bullishScore - timeframeStates['4h'].bullishScore);
      const conflictLevel = gap >= CONFLICT_LOW_GAP ? 'High' : gap >= CONFLICT_MEDIUM_GAP ? 'Medium' : 'Low';
      conflictZones.push({
        description: 'Macro Trend Mismatch (Daily vs 4H)',
        timeframe: '1d/4h',
        bullishScore: Math.round((timeframeStates['1d'].bullishScore + timeframeStates['4h'].bullishScore) / 2),
        bearishScore: Math.round((timeframeStates['1d'].bearishScore + timeframeStates['4h'].bearishScore) / 2),
        gap,
        conflictLevel,
      });
    }
    
    // Check Pullbacks
    for (const tf of ['1h', '15m', '5m']) {
      if (timeframeStates[tf].state === 'PULLBACK') {
        const bullishScore = timeframeStates[tf].bullishScore;
        const bearishScore = timeframeStates[tf].bearishScore;
        const gap = Math.abs(bullishScore - bearishScore);
        const conflictLevel = gap >= CONFLICT_LOW_GAP ? 'High' : gap >= CONFLICT_MEDIUM_GAP ? 'Medium' : 'Low';
        conflictZones.push({
          description: `${tf.toUpperCase()} Pullback Active`,
          timeframe: tf,
          bullishScore,
          bearishScore,
          gap,
          conflictLevel,
        });
      }
    }
  }

  // Add consolidation squeeze alerts
  for (const tf of timeframes) {
    if (timeframeStates[tf].bias === 'Neutral') {
      const bullishScore = timeframeStates[tf].bullishScore;
      const bearishScore = timeframeStates[tf].bearishScore;
      const gap = Math.abs(bullishScore - bearishScore);
      const conflictLevel = gap < CONFLICT_MEDIUM_GAP ? 'High' : gap < CONFLICT_LOW_GAP ? 'Medium' : 'Low';
      conflictZones.push({
        description: `${tf.toUpperCase()} Consolidation`,
        timeframe: tf,
        bullishScore,
        bearishScore,
        gap,
        conflictLevel,
      });
    }
  }

  // Overall Conflict Level
  let conflictLevel: 'Low' | 'Medium' | 'High' = 'Low';
  if (conflictZones.some((z) => z.conflictLevel === 'High')) {
    conflictLevel = 'High';
  } else if (conflictZones.some((z) => z.conflictLevel === 'Medium')) {
    conflictLevel = 'Medium';
  }
  const conflictZoneCount = conflictZones.length;

  // 6. Directional Confidence
  let directionalConfidence: 'Very High' | 'High' | 'Medium' | 'Low' | 'No Conviction' = 'No Conviction';
  if (confidenceSpread >= CONFIDENCE_VERY_HIGH_MIN) {
    directionalConfidence = 'Very High';
  } else if (confidenceSpread >= CONFIDENCE_HIGH_MIN) {
    directionalConfidence = 'High';
  } else if (confidenceSpread >= CONFIDENCE_MEDIUM_MIN) {
    directionalConfidence = 'Medium';
  } else if (confidenceSpread >= CONFIDENCE_LOW_MIN) {
    directionalConfidence = 'Low';
  }

  // 7. Bias Strength
  let biasStrength: 'VERY_WEAK' | 'WEAK' | 'MODERATE' | 'STRONG' | 'EXTREME' = 'VERY_WEAK';
  if (confidenceSpread >= BIAS_EXTREME_MIN) {
    biasStrength = 'EXTREME';
  } else if (confidenceSpread >= BIAS_STRONG_MIN) {
    biasStrength = 'STRONG';
  } else if (confidenceSpread >= BIAS_MODERATE_MIN) {
    biasStrength = 'MODERATE';
  } else if (confidenceSpread >= BIAS_WEAK_MIN) {
    biasStrength = 'WEAK';
  }

  // 8. Timeframes Agreeing & Agreement Percentage
  let timeframesAgreeing = 0;
  if (dominantMTFBias !== 'Neutral') {
    for (const tf of timeframes) {
      if (timeframeStates[tf].bias === dominantMTFBias) {
        timeframesAgreeing++;
      }
    }
  }
  const agreementPercentage = (timeframesAgreeing / timeframes.length) * 100;

  // 9. Verdict
  let mtfVerdict: 'Trade' | 'Do Not Trade' = 'Do Not Trade';
  if (dominantMTFBias !== 'Neutral' && confidenceSpread >= WEAK_CONVICTION_SPREAD) {
    mtfVerdict = 'Trade';
  }

  // 10. Market Regime classification Engine
  let marketRegime: 'TRENDING' | 'RANGING' | 'EXPANDING' | 'CONTRACTING' | 'REVERSAL' = 'RANGING';

  const lowestTf = mtfData['5m'] || mtfData['15m'] || mtfData['1h'] || [];
  const lowestVolAnalysis = calculateVolatilityIntelligence(lowestTf);
  const volState = lowestVolAnalysis.state;

  if (volState === 'CONTRACTING') {
    marketRegime = 'CONTRACTING';
  } else if (volState === 'EXPLOSIVE' || volState === 'EXPANDING') {
    marketRegime = 'EXPANDING';
  } else if (
    ((timeframeStates['15m'] && timeframeStates['15m'].state === 'REVERSAL') ||
     (timeframeStates['5m'] && timeframeStates['5m'].state === 'REVERSAL')) &&
    alignmentScore >= 60
  ) {
    marketRegime = 'REVERSAL';
  } else if (dominantMTFBias !== 'Neutral' && alignmentScore >= 60) {
    marketRegime = 'TRENDING';
  } else {
    marketRegime = 'RANGING';
  }

  // 11. Explanation Summary
  let explanation = '';
  if (dominantMTFBias !== 'Neutral') {
    explanation = `Multi-timeframe trend is dominantly ${dominantMTFBias} with ${alignmentScore}% alignment (${agreementPercentage}% agreement). `;
    explanation += `Bias strength is ${biasStrength} (spread: ${confidenceSpread}) and directional confidence is ${directionalConfidence}. `;
    explanation += `Market regime classified as ${marketRegime}. Verdict: ${mtfVerdict}.`;
  } else {
    explanation = `Macro trend bias is Neutral. Market is ranging or consolidative across key timeframes (regime: ${marketRegime}). Verdict: ${mtfVerdict}.`;
  }

  return {
    alignmentScore,
    dominantTrend,
    timeframeStates,
    conflictZones,
    explanation,
    bullishMTFScore,
    bearishMTFScore,
    dominantMTFBias,
    confidenceSpread,
    directionalConfidence,
    biasStrength,
    timeframesAgreeing,
    agreementPercentage,
    conflictZoneCount,
    conflictLevel,
    mtfVerdict,
    marketRegime,
  };
}

