import { Candle } from '../strategies/types';
import { SpikeAnalysis } from './spike-engine';

export interface TickData {
  price: number;
  timestamp: number; // epoch milliseconds
}

export class TickAccelerationTracker {
  private ticksMap = new Map<string, TickData[]>();
  private maxTicks = 20;

  addTick(instrument: string, price: number, timestampMs: number) {
    const ticks = this.ticksMap.get(instrument) || [];
    ticks.push({ price, timestamp: timestampMs });
    if (ticks.length > this.maxTicks) {
      ticks.shift();
    }
    this.ticksMap.set(instrument, ticks);
  }

  calculateTickVelocity(instrument: string): number {
    const ticks = this.ticksMap.get(instrument) || [];
    if (ticks.length < 5) return 2000; // default 2 seconds

    let totalGap = 0;
    for (let i = 1; i < ticks.length; i++) {
      totalGap += ticks[i].timestamp - ticks[i - 1].timestamp;
    }
    return totalGap / (ticks.length - 1); // average gap in ms
  }

  calculateTickMomentum(instrument: string): number {
    const ticks = this.ticksMap.get(instrument) || [];
    if (ticks.length < 5) return 0;

    const first = ticks[0];
    const last = ticks[ticks.length - 1];
    const timeDelta = (last.timestamp - first.timestamp) / 1000; // seconds
    if (timeDelta <= 0) return 0;

    return (last.price - first.price) / timeDelta; // price change per second
  }

  analyzeSpikeLikelihood(
    instrument: string,
    candles: Candle[],
    baseAnalysis: SpikeAnalysis
  ): SpikeAnalysis {
    const isBoom = instrument.toUpperCase().startsWith('BOOM');
    const isCrash = instrument.toUpperCase().startsWith('CRASH');

    if (!isBoom && !isCrash) return baseAnalysis;

    const velocity = this.calculateTickVelocity(instrument);

    // Normal tick frequency is ~2000ms.
    // If tick rate accelerates below 800ms, it indicates algorithmic coiling.
    const isCoiling = velocity < 800;

    let additionalScore = 0;
    let tickDetails = `Tick interval: ${Math.round(velocity)}ms. `;

    if (isCoiling) {
      additionalScore += 15;
      tickDetails += '🔥 Tick frequency accelerated (coiling).';
    } else if (velocity < 1200) {
      additionalScore += 8;
      tickDetails += '⚡ Tick frequency slightly elevated.';
    } else {
      tickDetails += 'Stable tick frequency.';
    }

    const combinedScore = Math.min(100, baseAnalysis.score + additionalScore);
    let probability = baseAnalysis.probability;
    if (combinedScore >= 80) {
      probability = 'VERY HIGH';
    } else if (combinedScore >= 55) {
      probability = 'HIGH';
    } else if (combinedScore >= 30) {
      probability = 'MODERATE';
    }

    const factors = [
      ...baseAnalysis.factors,
      {
        name: 'Tick Velocity (Edge)',
        score: additionalScore,
        maxScore: 15,
        details: tickDetails,
      },
    ];

    let explanation = `Tick-edge spike probability is ${probability} (${combinedScore}/100). `;
    if (probability === 'VERY HIGH') {
      explanation += 'Tick frequency and price structure show immediate explosive alignment.';
    } else if (probability === 'HIGH') {
      explanation += 'Accelerating tick frequency near key structural zones.';
    } else {
      explanation += baseAnalysis.explanation;
    }

    return {
      ...baseAnalysis,
      probability,
      score: combinedScore,
      factors,
      explanation,
    };
  }
}

const trackerInstance = new TickAccelerationTracker();
export function getTickTracker() {
  return trackerInstance;
}
