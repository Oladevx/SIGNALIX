'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
// Next.js routing uses next/link, which is imported below as LinkNext.
// We avoid importing react-router-dom as it is not a project dependency in Next.js.
// Let's import Lucide icons:
import { 
  GraduationCap, 
  Award, 
  Flame, 
  BookOpen, 
  ArrowLeft, 
  CheckCircle, 
  XCircle, 
  Play, 
  RotateCcw, 
  Sliders, 
  Zap, 
  ShieldAlert, 
  Sparkles, 
  ChevronRight, 
  Lock, 
  Activity,
  ArrowRight,
  TrendingUp,
  Volume2,
  VolumeX,
  Target
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import { useAcademyStore, calculateLevel, LessonConfig } from '@/store/academy-store';

import LinkNext from 'next/link';

// ── Mock sound player using Web Audio API ──────────────────────────────────
const playAudioFeedback = (type: 'correct' | 'incorrect' | 'levelup') => {
  if (typeof window === 'undefined') return;
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'correct') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      osc.start();
      osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.12); // G5
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.stop(ctx.currentTime + 0.4);
    } else if (type === 'incorrect') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(120.00, ctx.currentTime); // Low buzz
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      osc.start();
      osc.frequency.setValueAtTime(95.00, ctx.currentTime + 0.15); 
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
      osc.stop(ctx.currentTime + 0.5);
    } else if (type === 'levelup') {
      osc.type = 'triangle';
      const notes = [261.63, 329.63, 392.00, 523.25]; // C4 -> E4 -> G4 -> C5
      osc.start();
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      notes.forEach((freq, idx) => {
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.1);
      });
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.6);
      osc.stop(ctx.currentTime + 0.6);
    }
  } catch (e) {
    console.warn('Web Audio API not allowed or blocked:', e);
  }
};

// ── Lesson Databases ───────────────────────────────────────────────────────
const LESSONS: LessonConfig[] = [
  {
    id: '1.1',
    module: 1,
    title: 'Market Structure & BOS',
    subtitle: 'Identify breaks of structure to trade with the trend.',
    conceptText: 'Price moves in structures of Swing Highs and Swing Lows. In a Bullish Market, a Break of Structure (BOS) occurs when the candle closes ABOVE the previous swing high, indicating continuation. In a Bearish Market, a BOS occurs when it closes BELOW the previous swing low. Trading always aligns with the post-BOS trend.',
    marketExampleDesc: 'This Volatility 75 index chart shows a clear swing high formation followed by a strong breakout candle. When the price breaks past the swing high, the structural continuation is confirmed.',
    canvasPrompt: 'Click on the Break of Structure (BOS) horizontal line trigger zone (where candle breaks the previous peak).',
    canvasCorrectX: [320, 390],
    canvasCorrectY: [70, 110],
    simulationPrompt: 'Set a BUY Stop Order exactly at the BOS breakout level ($101.50) to catch the continuation momentum.',
    simulationChance: 0.85,
    xpReward: 100,
    quiz: [
      {
        question: 'What defines a Break of Structure (BOS)?',
        options: [
          'A simple wick touching a previous high and retracing',
          'A candle body closing past the previous Swing High or Swing Low',
          'A massive spike in trading volume without price action changes',
          'Price consolidating inside a narrow range'
        ],
        correctIndex: 1,
        explanation: 'A true BOS requires a candle body close past the previous Swing peak or valley. Wicks without body closes represent sweeps, not breaks.'
      },
      {
        question: 'What does a CHoCH (Change of Character) indicate compared to a BOS?',
        options: [
          'It indicates trend continuation',
          'It represents a minor pullback',
          'It is the first sign of a potential trend reversal',
          'It shows that the broker is checking connection stability'
        ],
        correctIndex: 2,
        explanation: 'CHoCH is the breach of the opposing structural level (e.g. bullish structure breaking a swing low), representing a trend shift, whereas BOS is a trend continuation.'
      },
      {
        question: 'In a bullish trend, which structural points are we expecting the market to respect?',
        options: [
          'Lower Lows',
          'Higher Highs only',
          'Higher Lows (preventing deep breaches)',
          'All equal highs'
        ],
        correctIndex: 2,
        explanation: 'Bullish trends are sustained by respecting Higher Lows. If a Higher Low is broken, the structure shifts (CHoCH).'
      }
    ]
  },
  {
    id: '1.2',
    module: 1,
    title: 'Order Blocks (Mitigation)',
    subtitle: 'Find institutional footprints in buy and sell zones.',
    conceptText: 'Order Blocks represent institutional accumulation zones. A Bullish Order Block is the last down-close candle before an impulsive move up that breaks structure. A Bearish Order Block is the last up-close candle before a drop. Institutions leave limit orders inside these candles, making them support/resistance zones.',
    marketExampleDesc: 'In this synthetic index sample, notice the large green candles moving upward. At the bottom lies the final red candle that preceded the expansion. This is the unmitigated Order Block.',
    canvasPrompt: 'Click on the Bullish Order Block candle (the red base candle at the start of the impulse).',
    canvasCorrectX: [80, 140],
    canvasCorrectY: [110, 150],
    simulationPrompt: 'Place a BUY Limit order at the top of the Bullish Order Block ($98.20) to capture the mitigation bounce.',
    simulationChance: 0.75,
    xpReward: 120,
    quiz: [
      {
        question: 'What is a Bullish Order Block?',
        options: [
          'The highest candle in a trend',
          'The last down-close candle before a strong upward expansion that breaks structure',
          'Any green candle with a long wick',
          'An indicator line on the main chart panel'
        ],
        correctIndex: 1,
        explanation: 'A Bullish OB is the origin of the impulse. It represents the zone where institutions accumulated buy orders before price expanded.'
      },
      {
        question: 'What does "Mitigation" mean in SMC?',
        options: [
          'Closing a losing trade immediately',
          'Price returning to an Order Block to trigger remaining institutional limit orders and close drawdowns',
          'Adding more positions to a winning trend',
          'Calculating the stop loss value based on account sizes'
        ],
        correctIndex: 1,
        explanation: 'Mitigation occurs when price retraces to the Order Block, allowing institutions to trigger remaining buy limits and close their sell-side drawdowns at breakeven.'
      },
      {
        question: 'Which factor gives an Order Block the highest probability of holding?',
        options: [
          'It is very large and wide',
          'It is followed by a Break of Structure (BOS) and leaves a Fair Value Gap (FVG)',
          'It occurred during a weekend session',
          'It has a very short wick'
        ],
        correctIndex: 1,
        explanation: 'An OB followed by a BOS and FVG proves institutional intent and leaves an imbalance, guaranteeing a high-probability bounce when revisited.'
      }
    ]
  },
  {
    id: '1.3',
    module: 1,
    title: 'Fair Value Gaps (FVG)',
    subtitle: 'Spot price imbalances and magnet liquidity zones.',
    conceptText: 'A Fair Value Gap is a 3-candle imbalance. It is defined as the empty space between Candle 1\'s High and Candle 3\'s Low in an upward impulse (or Candle 1\'s Low and Candle 3\'s High in a downward move). This gap represents inefficient pricing, acting as a magnet that price will retrace to fill.',
    marketExampleDesc: 'Here, candle 2 is massive and impulsive. Notice that candle 1\'s upper wick and candle 3\'s lower wick do not touch. This unmitigated gap is a Fair Value Gap.',
    canvasPrompt: 'Click inside the Fair Value Gap zone (the imbalance gap between Candle 1 and Candle 3).',
    canvasCorrectX: [200, 270],
    canvasCorrectY: [80, 120],
    simulationPrompt: 'Place a BUY Limit order in the upper 50% of the FVG ($103.10) to catch the discount fill.',
    simulationChance: 0.80,
    xpReward: 150,
    quiz: [
      {
        question: 'How is a Bullish Fair Value Gap (FVG) defined structurally?',
        options: [
          'The gap between Candle 1\'s High and Candle 3\'s Low',
          'The gap between Candle 1\'s Open and Candle 3\'s Close',
          'The difference between bid and ask prices',
          'Any empty space on the trading terminal'
        ],
        correctIndex: 0,
        explanation: 'A bullish FVG is the unfilled space between the high of the first candle and the low of the third candle, showing where buying was too aggressive for sellers to match.'
      },
      {
        question: 'Why do we treat Fair Value Gaps as "magnets" for price?',
        options: [
          'Because brokers enforce price checks',
          'Because the market naturally seeks to rebalance structural price inefficiencies',
          'Because indicators force charts to retrace',
          'Because traders set wicks manually'
        ],
        correctIndex: 1,
        explanation: 'FVGs represent inefficient price delivery. Algorithms and institutional orders naturally pull price back to fill these imbalances to ensure smooth price delivery.'
      },
      {
        question: 'What is the "Consequent Encroachment" of an FVG?',
        options: [
          'The very start of the gap',
          'The 50% equilibrium mark of the FVG zone',
          'The invalidation level at the bottom',
          'The peak of candle 3\'s wick'
        ],
        correctIndex: 1,
        explanation: 'Consequent Encroachment (CE) is the exact 50% mid-point of the FVG. It represents a high-confluence level where price frequently bounces.'
      }
    ]
  },
  {
    id: '2.1',
    module: 2,
    title: 'Synthetic Index Mechanics',
    subtitle: 'Trade continuous, math-drift markets without news.',
    conceptText: 'Synthetic Indices are generated using cryptographic random algorithms. They are completely independent of financial news or geopolitical developments, moving continuously 24/7. Understanding their mathematical drift characteristics prevents you from looking for fundamental announcements that do not exist.',
    marketExampleDesc: 'This continuous tick chart exhibits mathematical trends. It respects technical structure (BOS, OB) purely based on liquidity models.',
    canvasPrompt: 'Click on the mathematical trendline support origin at the bottom-left.',
    canvasCorrectX: [50, 100],
    canvasCorrectY: [120, 150],
    simulationPrompt: 'Set a BUY Limit order at the drift median ($100.80) to capture the automated liquidity refill.',
    simulationChance: 0.80,
    xpReward: 120,
    quiz: [
      {
        question: 'What generates Synthetic Indices prices?',
        options: [
          'Global economic supply and demand',
          'Central bank interest rate decisions',
          'Cryptographic random algorithms with constant volatility models',
          'Social media sentiment filters'
        ],
        correctIndex: 2,
        explanation: 'Synthetic Indices simulate real-world market volatility using secure, audited mathematical pricing generators, meaning they are active 24/7 without external news events.'
      },
      {
        question: 'How do fundamental news events impact Synthetic Indices?',
        options: [
          'They cause massive spreads to open',
          'They have zero impact on pricing',
          'They delay tick updates by up to 5 minutes',
          'They reset the trend lines'
        ],
        correctIndex: 1,
        explanation: 'Because the feed is entirely algorithmic and news-independent, geopolitical events have zero impact. Only structural price action holds.'
      },
      {
        question: 'What makes Synthetic Indices highly popular for technical traders?',
        options: [
          'They only move in one direction',
          'They feature clean price delivery, constant volatility, and run 24/7/365',
          'They have no spread charges',
          'They are regulated by central banks'
        ],
        correctIndex: 1,
        explanation: 'The absence of fundamental news gaps and their constant algorithmic volatility allows pure technical and price action patterns (SMC) to hold cleanly.'
      }
    ]
  },
  {
    id: '2.2',
    module: 2,
    title: 'Rejection & Acceleration',
    subtitle: 'Identify high-speed volatility margins.',
    conceptText: 'Volatility Indices undergo sudden acceleration spikes. A Rejection Zone is formed when price attempts to extend beyond standard deviation bounds and is aggressively pulled back by the pricing algorithm. Trading at these margins offers tight risk ranges and massive reward ratios.',
    marketExampleDesc: 'Look at the long wicks hitting the upper border. These rejection wicks are the algorithm exhausting expansion liquidity.',
    canvasPrompt: 'Click on the upper wick rejection peak where price reversed.',
    canvasCorrectX: [250, 310],
    canvasCorrectY: [10, 40],
    simulationPrompt: 'Place a SELL Limit order at the upper rejection peak ($105.40) to trade the algorithmic pullback.',
    simulationChance: 0.70,
    xpReward: 150,
    quiz: [
      {
        question: 'What is a Rejection Zone in synthetic indices?',
        options: [
          'A price zone that the broker blocks you from trading',
          'A zone where wicks are rejected, indicating swift pricing reversals at margins',
          'A trend continuation signal',
          'A failure to connect to the pricing client'
        ],
        correctIndex: 1,
        explanation: 'Rejection Zones are highlighted by long candles wicks showing that the algorithm has run out of buy/sell pressure at that extreme dev point.'
      },
      {
        question: 'How do rejection wicks differ from breakouts?',
        options: [
          'Rejection wicks lack body close confirmation beyond the high/low level',
          'Breakouts are always faster',
          'Rejection wicks only occur on Volatility 100 Index',
          'Breakouts have zero volume wicks'
        ],
        correctIndex: 0,
        explanation: 'A breakout requires a candle body close past the key zone. A rejection wick sweeps the liquidity and pulls back, leaving a long shadow/wick.'
      },
      {
        question: 'Where should your stop loss be set when trading rejection margins?',
        options: [
          'Directly at the entry price',
          'At the equilibrium mark of the candle body',
          'Slightly past the outer tip of the rejection wick shadow',
          'No stop loss is needed'
        ],
        correctIndex: 2,
        explanation: 'Setting the stop loss just beyond the rejection wick tip ensures that if the algorithm re-tests and breaches that extreme, the setup is invalidated.'
      }
    ]
  },
  {
    id: '3.1',
    module: 3,
    title: 'Confluence Setup Grading',
    subtitle: 'Grade setups before risk deployment.',
    conceptText: 'An A+ setup requires triple confluence: (1) Market Structure Alignment, (2) Mitigated Order Block retest, and (3) FVG fill discount. Setup grading prevents overtrading by filtering low-probability wicks. Grade A requires all three variables. Grade B has two. Grade C has one or none.',
    marketExampleDesc: 'This setup shows a clean BOS, a pullback to an unmitigated OB, and a simultaneous FVG fill. This is a Grade A Setup.',
    canvasPrompt: 'Click on the confluence intersection area where FVG fills inside the Order Block.',
    canvasCorrectX: [130, 180],
    canvasCorrectY: [80, 110],
    simulationPrompt: 'Place a BUY Limit order at the confluence entry ($99.50) with tight invalidation.',
    simulationChance: 0.90,
    xpReward: 150,
    quiz: [
      {
        question: 'What constitutes an A+ Grade confluence setup?',
        options: [
          'Any moving average crossover',
          'Alignment of Market structure, Order Block mitigation, and FVG imbalance',
          'High leverage on a continuous chart',
          'A setup recommended by social chat boards'
        ],
        correctIndex: 1,
        explanation: 'Confluence means multiple independent concepts align at the exact same price zone, maximizing the probability of a successful trade.'
      },
      {
        question: 'Why is Setup Grading critical for trading longevity?',
        options: [
          'It automatically doubles your profit margins',
          'It filters out low-probability entries, reducing overtrading and conserving capital',
          'It is required by brokers to withdraw funds',
          'It calculates your tax rates'
        ],
        correctIndex: 1,
        explanation: 'Grading setups forces you to wait for high-quality confluences. By ignoring low-grade (C-grade) setups, you keep your drawdown low.'
      },
      {
        question: 'If a setup has a BOS and an unmitigated Order Block, but no FVG, what grade is it?',
        options: [
          'Grade A+',
          'Grade B',
          'Grade C',
          'Invalidated'
        ],
        correctIndex: 1,
        explanation: 'It has two confluence factors (BOS + OB), so it is graded as a solid Grade B. While tradeable, it is lower probability than a Grade A setup with FVG.'
      }
    ]
  },
  {
    id: '3.2',
    module: 3,
    title: 'Drawdown Control & Sizing',
    subtitle: 'Calculate prop firm sizing rules.',
    conceptText: 'Prop firm success depends on drawdown controls. Never risk more than 1% of your account per setup. If daily maximum drawdown is 5%, lock the terminal after a 3% loss to prevent algorithmic account termination. Always calculate position sizes using: Risk Amount / Invalidation Distance.',
    marketExampleDesc: 'With a $100,000 account, a 1% risk equals $1,000. If the distance from Entry to Stop Loss is 50 pips, your position size is exactly 2 lots.',
    canvasPrompt: 'Click on the Stop Loss line representing maximum invalidation barrier.',
    canvasCorrectX: [50, 150],
    canvasCorrectY: [150, 170],
    simulationPrompt: 'Set a BUY Limit order at entry ($100.00) with a Stop Loss at $99.50, ensuring exactly 1% risk.',
    simulationChance: 0.85,
    xpReward: 200,
    quiz: [
      {
        question: 'If you have a $10,000 prop account with a 5% daily limit, what is your max daily dollar loss?',
        options: [
          '$1,000',
          '$500',
          '$100',
          '$5,000'
        ],
        correctIndex: 1,
        explanation: '5% of $10,000 is exactly $500. Exceeding this loss, even by a cent, results in immediate account violation.'
      },
      {
        question: 'What is the formula to calculate position size (lot size)?',
        options: [
          'Leverage / Invalidation distance',
          'Account Size * 2',
          'Risk Amount in Dollars / Invalidation Distance in Pips',
          'Total XP / 10'
        ],
        correctIndex: 2,
        explanation: 'Lot sizing must be dynamic. By dividing your exact risk dollar limit (e.g. $100) by the distance to stop loss (e.g. 20 pips), you guarantee you do not breach drawdown limits.'
      },
      {
        question: 'What should you do if your daily losses reach 3% on a 5% max drawdown account?',
        options: [
          'Double your trade size to recover losses',
          'Mute the screen and let trades run without SL',
          'Halt trading immediately and close the console for the day to preserve buffer',
          'Reset the terminal storage'
        ],
        correctIndex: 2,
        explanation: 'Stopping at 3% leaves a 2% buffer. news slippage or emotional decisions could wipe out the remaining 2% if you continue trading.'
      }
    ]
  }
];

const PATHS = [
  { id: 'smc', name: 'Smart Money Concepts', desc: 'Identify order blocks, market structures, and imbalances.' },
  { id: 'synthetics', name: 'Synthetic Index Mechanics', desc: 'Master algorithmic continuous drift markets and wicks.' },
  { id: 'risk_mgmt', name: 'Risk Intelligence Lab', desc: 'Control drawdown thresholds, size accounts, and grade confluences.' }
];

const PATH_REQUIREMENTS: Record<string, string[]> = {
  smc: ['1.1', '1.2', '1.3'],
  synthetics: ['2.1', '2.2'],
  risk_mgmt: ['3.1', '3.2']
};

const ALL_ACHIEVEMENTS = [
  { id: 'structure_architect', name: 'Structure Architect', desc: 'Completed SMC Path' },
  { id: 'synthetics_operator', name: 'Synthetics Operator', desc: 'Completed Synthetics Path' },
  { id: 'risk_commander', name: 'Risk Commander', desc: 'Completed Risk Path' },
  { id: 'streak_legend', name: 'Streak Legend', desc: 'Maintained 3+ Day Streak' }
];

export default function AcademyPage() {
  const supabase = useMemo(() => createClient(), []);
  
  // Zustand store triggers
  const {
    totalXp,
    currentLevel,
    dailyStreak,
    completedLessons,
    loading,
    activeLessonId,
    activeStep,
    canvasSelection,
    canvasCorrect,
    canvasAttempts,
    simulationStatus,
    simulationTicks,
    simulationIndex,
    simulationPosition,
    simulationLimitPrice,
    simulationLogs,
    quizAnswers,
    quizSubmitted,
    quizCorrect,
    fetchProgress,
    startLesson,
    resetLesson,
    nextStep,
    prevStep,
    setStep,
    selectCanvasPoint,
    resetCanvas,
    startSimulation,
    runSimulationTick,
    resetSimulation,
    selectQuizAnswer,
    submitQuiz,
    claimLessonRewards,
    resetStore,
    activePathId,
    achievements,
    certificates,
    switchPath,
    unlockAchievement,
    generateCertificate
  } = useAcademyStore();

  const [userId, setUserId] = useState<string | null>(null);
  const [showConfetti, setShowConfetti] = useState(false);
  const [levelUpFlash, setLevelUpFlash] = useState(false);
  const [aiCoachMsg, setAiCoachMsg] = useState<string>('');
  const [showCertModal, setShowCertModal] = useState(false);

  // Simulator interval ref
  const simIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Auto-unlock streak achievement
  useEffect(() => {
    if (dailyStreak >= 3 && !achievements.includes('streak_legend') && userId) {
      unlockAchievement('streak_legend', supabase);
    }
  }, [dailyStreak, achievements, unlockAchievement, supabase, userId]);

  const handleGenerateCertificate = async () => {
    const success = await generateCertificate(activePathId, supabase);
    if (success) {
      playAudioFeedback('levelup');
      setShowCertModal(true);
    } else {
      alert('Verification Failed: You have not completed all lessons in this path or a database error occurred.');
    }
  };

  // Sync auth and fetch progress
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) {
        setUserId(data.session.user.id);
        fetchProgress(supabase, data.session.user.id);
      }
    });
  }, [supabase, fetchProgress]);

  // AI recommendations based on user progress and active path
  const aiRecommendation = useMemo(() => {
    if (activePathId === 'smc') {
      const finishedSMC = ['1.1', '1.2', '1.3'].every(id => completedLessons.includes(id));
      if (finishedSMC) {
        return "SMC Module Certified! You have unlocked your Certificate for the Smart Money Concepts path. I recommend switching to Path 2: Volatility & Synthetic Index Mechanics.";
      }
      if (!completedLessons.includes('1.1')) {
        return "Smart Money Concepts: Launch Lesson 1.1: Market Structure & BOS next to master structural breaks.";
      }
      if (!completedLessons.includes('1.2')) {
        return "Smart Money Concepts: Practice Lesson 1.2: Order Blocks next to identify institutional mitigation setups.";
      }
      return "Smart Money Concepts: Launch Lesson 1.3: Fair Value Gaps (FVG) next to map price delivery inefficiencies.";
    }
    
    if (activePathId === 'synthetics') {
      const finishedSynthetics = ['2.1', '2.2'].every(id => completedLessons.includes(id));
      if (finishedSynthetics) {
        return "Synthetic Index Certified! You have unlocked your Certificate for this path. I recommend advancing to Path 3: Risk Intelligence Lab.";
      }
      if (!completedLessons.includes('2.1')) {
        return "Synthetic Index Mechanics: Begin Lesson 2.1 to understand cryptographic random pricing feeds and algorithms.";
      }
      return "Synthetic Index Mechanics: Begin Lesson 2.2 to master Rejection and Volatility Acceleration zones.";
    }

    if (activePathId === 'risk_mgmt') {
      const finishedRisk = ['3.1', '3.2'].every(id => completedLessons.includes(id));
      if (finishedRisk) {
        return "Risk Intelligence Certified! All paths resolved. Your confluence setup grading and drawdown controls are state-of-the-art.";
      }
      if (!completedLessons.includes('3.1')) {
        return "Risk Intelligence Lab: Start Lesson 3.1 to learn setup confluences (Grade A/B/C filters).";
      }
      return "Risk Intelligence Lab: Start Lesson 3.2 to master dynamic position lot sizing and daily drawdown control buffers.";
    }

    return "All training modules are complete! You are fully certified to trade high-confluence structures.";
  }, [completedLessons, activePathId]);

  const activeLesson = useMemo(() => {
    return LESSONS.find((l) => l.id === activeLessonId) || null;
  }, [activeLessonId]);

  // AI Coach personalized feedback based on performance
  useEffect(() => {
    if (activeStep === 5 && activeLesson) {
      // Calculate quiz score
      let correct = 0;
      activeLesson.quiz.forEach((q, idx) => {
        if (quizAnswers[idx] === q.correctIndex) correct++;
      });

      const message = `AI Audit: Operator resolved interactive exercises with ${canvasAttempts} click attempts, successfully executed the limit simulation on tick ${simulationIndex}, and scored ${correct}/3 on the conceptual quiz. ${
        correct === 3 
          ? "Perfect execution. Your structural reading is extremely precise." 
          : "Good attempt, but review the incorrect quiz explanations to refine structure validation."
      }`;
      setAiCoachMsg(message);
    }
  }, [activeStep, activeLesson, quizAnswers, canvasAttempts, simulationIndex]);

  // Simulation loop trigger
  useEffect(() => {
    if (simulationStatus === 'running' && activeLesson) {
      simIntervalRef.current = setInterval(() => {
        runSimulationTick(activeLesson, supabase);
      }, 800);
    } else {
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
    }

    return () => {
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
    };
  }, [simulationStatus, activeLesson, runSimulationTick, supabase]);

  // Handle lesson completion rewards
  const handleCompleteLesson = async () => {
    if (!activeLesson) return;
    const didLevelUp = await claimLessonRewards(activeLesson, supabase);
    if (didLevelUp) {
      playAudioFeedback('levelup');
      setShowConfetti(true);
      setLevelUpFlash(true);
      setTimeout(() => setLevelUpFlash(false), 3000);
      setTimeout(() => setShowConfetti(false), 5000);
    } else {
      playAudioFeedback('correct');
    }
    startLesson(''); // return to menu
  };

  const handleInteractiveClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!activeLesson || canvasSelection) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    selectCanvasPoint(x, y, activeLesson);
    if (x >= activeLesson.canvasCorrectX[0] && x <= activeLesson.canvasCorrectX[1] &&
        y >= activeLesson.canvasCorrectY[0] && y <= activeLesson.canvasCorrectY[1]) {
      playAudioFeedback('correct');
    } else {
      playAudioFeedback('incorrect');
    }
  };

  const handleQuizSubmit = () => {
    if (!activeLesson) return;
    submitQuiz(activeLesson);
    
    // Check if correct
    let correct = true;
    activeLesson.quiz.forEach((q, idx) => {
      if (quizAnswers[idx] !== q.correctIndex) correct = false;
    });

    if (correct) {
      playAudioFeedback('correct');
    } else {
      playAudioFeedback('incorrect');
    }
  };

  // Next XP target calculation
  const nextLevelXp = useMemo(() => {
    const nextLevel = currentLevel + 1;
    return Math.pow(nextLevel - 1, 2) * 100;
  }, [currentLevel]);

  const currentLevelStartXp = useMemo(() => {
    return Math.pow(currentLevel - 1, 2) * 100;
  }, [currentLevel]);

  const xpProgressPct = useMemo(() => {
    const totalDiff = nextLevelXp - currentLevelStartXp;
    const currentDiff = totalXp - currentLevelStartXp;
    return Math.min(100, Math.max(0, (currentDiff / totalDiff) * 100));
  }, [totalXp, currentLevel, nextLevelXp, currentLevelStartXp]);

  return (
    <div className="flex h-screen w-screen overflow-hidden select-none bg-[var(--bg-primary)] text-[var(--text-primary)] relative font-sans">
      
      {/* CONFETTI LAYER */}
      {showConfetti && (
        <div className="absolute inset-0 z-[120] pointer-events-none flex items-center justify-center overflow-hidden">
          <div className="text-4xl text-[#00E5FF] animate-bounce">🎉 LEVEL UP CONFETTI 🎉</div>
          {/* Confetti particles mock */}
          <div className="absolute w-2 h-2 bg-yellow-500 rounded-full animate-ping left-1/4 top-1/4" />
          <div className="absolute w-2 h-2 bg-[#00E5FF] rounded-full animate-ping right-1/4 top-1/3" />
          <div className="absolute w-2 h-2 bg-purple-500 rounded-full animate-ping left-1/3 bottom-1/4" />
        </div>
      )}

      {/* LEVEL UP FLASH BANNER */}
      {levelUpFlash && (
        <div className="fixed inset-0 z-[110] bg-black/85 flex flex-col items-center justify-center animate-fade-in pointer-events-auto">
          <div className="text-center space-y-4 max-w-sm p-8 rounded-2xl border border-[#00E5FF]/30 bg-[#090918]/95 shadow-[0_0_50px_rgba(0,240,255,0.25)]">
            <Award size={64} className="text-[#00E5FF] mx-auto animate-pulse" />
            <h2 className="text-3xl font-[Rajdhani,sans-serif] font-bold text-white tracking-widest uppercase animate-bounce">
              Level Completed!
            </h2>
            <p className="text-sm text-[#00ff96] font-bold tracking-wider uppercase font-mono">
              Reached Level {currentLevel}
            </p>
            <p className="text-xs text-gray-400 font-mono leading-relaxed">
              Mitigation parameters configured. High-confluence trading locks successfully unlocked.
            </p>
            <button
              onClick={() => setLevelUpFlash(false)}
              className="px-6 py-2 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] rounded-lg text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors"
            >
              Continue Operator
            </button>
          </div>
        </div>
      )}

      {/* LEFT NAVIGATION BAR */}
      <aside className="hidden md:flex w-14 bg-[var(--bg-secondary)] border-r border-[var(--border-color)] flex flex-col items-center py-4 justify-between shrink-0">
        <div className="flex flex-col items-center gap-6 w-full">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#8a2be2] to-[#00f0ff] flex items-center justify-center shadow-lg shadow-[#00f0ff]/10">
            <span className="font-display font-bold text-sm tracking-wider text-white">T</span>
          </div>
          <nav className="flex flex-col items-center gap-4 w-full">
            <LinkNext href="/dashboard" className="p-2.5 rounded-lg text-gray-500 hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/5 border border-transparent transition-all">
              <Activity size={18} />
            </LinkNext>
            <LinkNext href="/dashboard/journal" className="p-2.5 rounded-lg text-gray-500 hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/5 border border-transparent transition-all">
              <BookOpen size={18} />
            </LinkNext>
            <LinkNext href="/dashboard/academy" className="p-2.5 rounded-lg text-[#00f0ff] bg-black/5 dark:bg-white/5 border border-[#00f0ff]/20 shadow-md shadow-[#00f0ff]/5">
              <GraduationCap size={18} />
            </LinkNext>
          </nav>
        </div>
      </aside>

      {/* MAIN CONTENT SPACE */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        
        {/* HEADER */}
        <header className="flex items-center justify-between px-4 shrink-0 bg-[var(--bg-secondary)]/80 border-b border-[var(--border-color)]" style={{ height: 50 }}>
          <div className="flex items-center gap-2.5">
            <LinkNext href="/dashboard" className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/5 hover:bg-[#00E5FF]/10 text-white/70 hover:text-[#00E5FF] transition-all text-xs font-mono font-bold border border-white/5 hover:border-[#00E5FF]/20">
              <ArrowLeft size={13} /> TERMINAL
            </LinkNext>
            <span className="text-gray-500">|</span>
            <div className="flex flex-col">
              <span className="text-md font-bold tracking-widest font-[Rajdhani,sans-serif] text-[#00E5FF]">THORIX ACADEMY</span>
              <span className="text-[9px] text-gray-500 font-mono tracking-wider">INTERACTIVE TRAINING LAB</span>
            </div>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5 text-xs font-mono bg-black/20 dark:bg-white/5 px-2.5 py-1 rounded border border-white/5">
              <Flame size={14} className="text-amber-500 animate-pulse" />
              <span className="font-bold text-white/95">{dailyStreak} DAY STREAK</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono bg-black/20 dark:bg-white/5 px-2.5 py-1 rounded border border-white/5">
              <Zap size={14} className="text-[#00E5FF]" />
              <span className="font-bold text-white/95">{totalXp} XP</span>
            </div>
          </div>
        </header>

        {/* WORKSPACE */}
        <main className="flex-1 overflow-y-auto p-4 custom-scrollbar min-h-0">
          {!activeLessonId ? (
            
            // ── ROUTE 1: ACADEMY PROGRESS MAP (DASHBOARD) ───────────────────
            <div className="max-w-4xl mx-auto space-y-6 pb-12">
              
              {/* Progress Profile Header */}
              <div className="bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl p-5 shadow-lg relative overflow-hidden flex flex-col md:flex-row gap-6 items-center">
                <div className="absolute top-0 right-0 w-32 h-32 bg-[#00E5FF]/5 rounded-full blur-xl pointer-events-none" />
                
                {/* Level badge */}
                <div className="relative w-24 h-24 rounded-full border-4 border-[#00E5FF]/20 flex flex-col items-center justify-center shrink-0 shadow-lg shadow-[#00E5FF]/5">
                  <Award size={36} className="text-[#00E5FF] mb-0.5" />
                  <span className="text-xs font-mono text-gray-400 uppercase">Level</span>
                  <span className="text-2xl font-bold font-display text-white leading-none">{currentLevel}</span>
                </div>

                {/* Progress Stats */}
                <div className="flex-1 space-y-3 w-full">
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className="text-gray-400">XP PROGRESS TO LEVEL {currentLevel + 1}</span>
                    <span className="text-white font-bold">{totalXp - currentLevelStartXp} / {nextLevelXp - currentLevelStartXp} XP</span>
                  </div>
                  
                  {/* Progress bar */}
                  <div className="w-full bg-black/20 dark:bg-white/5 h-2 rounded-full overflow-hidden border border-white/5">
                    <div 
                      className="h-full bg-gradient-to-r from-purple-600 to-[#00E5FF] rounded-full transition-all duration-500"
                      style={{ width: `${xpProgressPct}%` }}
                    />
                  </div>

                  <div className="flex justify-between text-[10px] text-gray-500 uppercase tracking-widest font-mono">
                    <span>Unlocked: {completedLessons.length} / {LESSONS.length} modules</span>
                    <span>Streak preserves 🔥</span>
                  </div>
                </div>
              </div>

              {/* Path Switcher Tabs */}
              <div className="space-y-3">
                <h3 className="font-[Rajdhani,sans-serif] text-xs font-bold uppercase tracking-widest text-[#00E5FF] border-b border-[var(--border-color)] pb-1 flex items-center gap-1.5">
                  📁 SELECT ACADEMY PATH
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {PATHS.map(path => {
                    const isActive = activePathId === path.id;
                    const reqs = PATH_REQUIREMENTS[path.id] || [];
                    const isCompleted = reqs.every(id => completedLessons.includes(id));

                    return (
                      <button
                        key={path.id}
                        onClick={() => switchPath(path.id)}
                        className={`p-4 rounded-xl border text-left transition-all relative overflow-hidden group ${
                          isActive 
                            ? 'bg-gradient-to-tr from-[#00E5FF]/10 to-transparent border-[#00E5FF] shadow-[0_0_15px_rgba(0,229,255,0.08)]' 
                            : 'bg-[var(--bg-secondary)] border-[var(--border-color)] hover:border-gray-500'
                        }`}
                      >
                        <div className="flex justify-between items-center mb-1">
                          <span className={`text-[9px] font-mono font-bold uppercase ${isActive ? 'text-[#00E5FF]' : 'text-gray-400'}`}>
                            {path.id === 'smc' ? 'SMC PATH' : path.id === 'synthetics' ? 'SYNTHETICS PATH' : 'RISK PATH'}
                          </span>
                          {isCompleted && (
                            <span className="text-[8px] px-1.5 py-0.5 bg-[#00c87a]/10 text-[#00c87a] border border-[#00c87a]/20 rounded font-mono font-bold uppercase">
                              COMPLETED
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-1 group-hover:text-[#00E5FF] transition-colors">{path.name}</h4>
                        <p className="text-[10px] text-gray-500 font-mono leading-normal">{path.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* AI Coach recommendation */}
              <div className="bg-[#00E5FF]/5 border border-[#00E5FF]/25 rounded-xl p-4 flex gap-3.5 items-start">
                <Sparkles className="text-[#00E5FF] shrink-0 mt-0.5 animate-pulse" size={18} />
                <div className="space-y-1">
                  <h4 className="text-[10px] uppercase font-bold tracking-wider text-[#00E5FF] font-mono">AI Study Coach Recommendation</h4>
                  <p className="text-xs text-[var(--text-secondary)] font-mono leading-relaxed">{aiRecommendation}</p>
                </div>
              </div>

              {/* Certificate Claim Area */}
              {(() => {
                const reqs = PATH_REQUIREMENTS[activePathId] || [];
                const isPathCompleted = reqs.every(id => completedLessons.includes(id));
                const activePath = PATHS.find(p => p.id === activePathId);

                if (!isPathCompleted) return null;

                return (
                  <div className="bg-gradient-to-r from-purple-950/20 to-[#00E5FF]/10 border border-[#00E5FF]/30 rounded-xl p-5 flex flex-col md:flex-row justify-between items-center gap-4 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-24 h-24 bg-purple-500/5 rounded-full blur-xl pointer-events-none" />
                    <div className="space-y-1 text-left w-full md:w-auto">
                      <h4 className="text-sm font-bold text-white uppercase tracking-wider font-display flex items-center gap-2">
                        🏆 PATH CERTIFICATE UNLOCKED
                      </h4>
                      <p className="text-xs text-gray-400 font-mono leading-normal">
                        You have fully audited and completed all modules in the {activePath?.name}.
                      </p>
                    </div>
                    {certificates[activePathId] ? (
                      <button
                        onClick={() => setShowCertModal(true)}
                        className="px-5 py-2.5 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] rounded-lg text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors shrink-0 shadow-lg shadow-[#00E5FF]/10"
                      >
                        View Certificate
                      </button>
                    ) : (
                      <button
                        onClick={handleGenerateCertificate}
                        className="px-5 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-lg text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-all shrink-0 shadow-lg shadow-purple-600/20"
                      >
                        Generate Certificate
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Achievements Section */}
              <div className="space-y-3">
                <h3 className="font-[Rajdhani,sans-serif] text-xs font-bold uppercase tracking-widest text-[#00E5FF] border-b border-[var(--border-color)] pb-1 flex items-center gap-1.5">
                  🏆 UNLOCKED OPERATOR MILESTONES
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {ALL_ACHIEVEMENTS.map(ach => {
                    const isUnlocked = achievements.includes(ach.id);
                    return (
                      <div
                        key={ach.id}
                        className={`border rounded-xl p-3 flex items-center gap-3 transition-all relative ${
                          isUnlocked
                            ? 'bg-[var(--bg-secondary)] border-[#00E5FF]/30 shadow-md shadow-[#00E5FF]/5'
                            : 'bg-black/10 dark:bg-white/[0.01] border-white/5 opacity-40'
                        }`}
                      >
                        <div className={`p-2 rounded-lg ${isUnlocked ? 'bg-[#00E5FF]/10 text-[#00E5FF]' : 'bg-white/5 text-gray-500'}`}>
                          {ach.id === 'structure_architect' && <Award size={18} />}
                          {ach.id === 'synthetics_operator' && <Target size={18} />}
                          {ach.id === 'risk_commander' && <ShieldAlert size={18} />}
                          {ach.id === 'streak_legend' && <Flame size={18} />}
                        </div>
                        <div className="text-left">
                          <h5 className="text-[11px] font-bold text-white uppercase tracking-wider">{ach.name}</h5>
                          <p className="text-[9px] text-gray-500 font-mono leading-none mt-0.5">{ach.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Modules & Lesson Map Grid */}
              <div className="space-y-6">
                <h3 className="font-[Rajdhani,sans-serif] text-lg font-bold uppercase tracking-wider text-[#00E5FF] border-b border-[var(--border-color)] pb-2 flex items-center gap-2">
                  <GraduationCap size={20} /> active path syllabus
                </h3>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(() => {
                    const activeModule = activePathId === 'smc' ? 1 : activePathId === 'synthetics' ? 2 : 3;
                    const filteredLessons = LESSONS.filter(lesson => lesson.module === activeModule);

                    return filteredLessons.map((lesson, idx) => {
                      const isCompleted = completedLessons.includes(lesson.id);
                      const isLocked = idx > 0 && !completedLessons.includes(filteredLessons[idx - 1].id);

                      return (
                        <div 
                          key={lesson.id}
                          className={`border rounded-xl p-4 flex flex-col justify-between transition-all duration-300 relative ${
                            isLocked 
                              ? 'bg-black/10 dark:bg-white/[0.01] border-white/5 opacity-50' 
                              : isCompleted
                                ? 'bg-[var(--bg-secondary)] border-[#00c87a]/30 shadow-md shadow-[#00c87a]/5'
                                : 'bg-[var(--bg-secondary)] border-[#00E5FF]/20 hover:border-[#00E5FF]/50 shadow-lg hover:shadow-[#00E5FF]/5 hover:scale-[1.02] cursor-pointer'
                          }`}
                          onClick={() => {
                            if (!isLocked) startLesson(lesson.id);
                          }}
                        >
                          <div>
                            {/* Module Badge */}
                            <div className="flex justify-between items-center mb-3">
                              <span className="text-[8px] px-1.5 py-0.5 bg-white/5 border border-white/10 text-gray-400 font-mono font-bold rounded uppercase">
                                MODULE {lesson.module}
                              </span>
                              {isLocked ? (
                                <Lock size={12} className="text-gray-500" />
                              ) : isCompleted ? (
                                <CheckCircle size={14} className="text-[#00c87a] fill-[#00c87a]/10" />
                              ) : (
                                <span className="w-2 h-2 rounded-full bg-[#00E5FF] animate-ping" />
                              )}
                            </div>

                            <h4 className="text-sm font-bold font-display text-white mb-1 uppercase tracking-wide">
                              {lesson.id} {lesson.title}
                            </h4>
                            <p className="text-[11px] text-gray-500 leading-normal mb-6">
                              {lesson.subtitle}
                            </p>
                          </div>

                          <div className="flex justify-between items-center pt-2 border-t border-white/5 mt-auto">
                            <span className="text-[10px] text-gray-500 font-mono">
                              REWARD: <strong className="text-[#00E5FF] font-bold">{lesson.xpReward} XP</strong>
                            </span>
                            {!isLocked && (
                              <span className={`text-[10px] font-bold font-display uppercase tracking-wider flex items-center gap-1 ${
                                isCompleted ? 'text-[#00c87a]' : 'text-[#00E5FF]'
                              }`}>
                                {isCompleted ? 'REVIEW' : 'START'} <ArrowRight size={12} />
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

            </div>
          ) : (

            // ── ROUTE 2: ACTIVE LESSON WORKSPACE ─────────────────────────────
            <div className="max-w-3xl mx-auto space-y-6">
              
              {/* Lesson Step Progress Header */}
              <div className="bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl p-4 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <button 
                    onClick={() => startLesson('')} 
                    className="p-1.5 rounded hover:bg-white/5 text-gray-400 hover:text-white transition-colors"
                    title="Exit Lesson"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <div>
                    <h3 className="text-xs font-bold text-white uppercase tracking-wider font-display">{activeLesson?.title}</h3>
                    <p className="text-[9px] text-[#00E5FF] font-mono tracking-widest uppercase">
                      Step {activeStep + 1} of 6 // {
                        activeStep === 0 ? 'Concept' :
                        activeStep === 1 ? 'Market Example' :
                        activeStep === 2 ? 'Interactive Click' :
                        activeStep === 3 ? 'Trading Simulator' :
                        activeStep === 4 ? 'Quick Quiz' : 'AI Analysis Hub'
                      }
                    </p>
                  </div>
                </div>

                {/* Micro Steps Indicator bar */}
                <div className="flex gap-1">
                  {Array.from({ length: 6 }).map((_, stepIdx) => (
                    <div 
                      key={stepIdx} 
                      className={`h-1.5 w-6 rounded-full transition-all ${
                        stepIdx <= activeStep ? 'bg-[#00E5FF]' : 'bg-white/5 border border-white/5'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Lesson Body Content Card */}
              <div className="bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl p-6 shadow-xl relative min-h-[360px] flex flex-col justify-between">
                
                {/* STEP 0: CONCEPT EXPLANATION */}
                {activeStep === 0 && activeLesson && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <h4 className="text-[10px] uppercase font-bold text-[#00E5FF] tracking-widest font-mono">Concept Briefing</h4>
                      <p className="text-xs text-[var(--text-secondary)] font-mono leading-relaxed">{activeLesson.conceptText}</p>
                    </div>

                    {/* SVG Concept Animation */}
                    <div className="h-48 rounded-lg bg-[#040c14] border border-[#0a1a24] relative overflow-hidden flex items-center justify-center p-4">
                      {activeLessonId === '1.1' && (
                        <svg className="w-full h-full max-w-sm" viewBox="0 0 400 180">
                          {/* Uptrend grid line */}
                          <path d="M 50,140 L 120,110 L 150,130 L 220,80 L 250,100 L 340,40" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="2" strokeDasharray="3 3" />
                          
                          {/* Swing high line */}
                          <line x1="220" y1="80" x2="350" y2="80" stroke="rgba(0,240,255,0.3)" strokeWidth="1.5" strokeDasharray="4 4" />
                          <text x="260" y="74" fill="#00E5FF" fontSize="9" fontFamily="monospace" letterSpacing="0.05em">SWING HIGH RESISTANCE</text>

                          {/* Price candles SVG */}
                          <line x1="50" y1="160" x2="50" y2="120" stroke="#00c87a" strokeWidth="2" />
                          <rect x="42" y="150" width="16" height="20" fill="#00c87a" />
                          
                          <line x1="120" y1="130" x2="120" y2="90" stroke="#00c87a" strokeWidth="2" />
                          <rect x="112" y="105" width="16" height="15" fill="#00c87a" />

                          <line x1="150" y1="145" x2="150" y2="115" stroke="#ff3d5a" strokeWidth="2" />
                          <rect x="142" y="120" width="16" height="15" fill="#ff3d5a" />

                          <line x1="220" y1="100" x2="220" y2="70" stroke="#00c87a" strokeWidth="2" />
                          <rect x="212" y="75" width="16" height="20" fill="#00c87a" />

                          <line x1="250" y1="120" x2="250" y2="90" stroke="#ff3d5a" strokeWidth="2" />
                          <rect x="242" y="95" width="16" height="20" fill="#ff3d5a" />

                          {/* Breakout Candle (BOS) */}
                          <line x1="320" y1="90" x2="320" y2="30" stroke="#00c87a" strokeWidth="2" className="animate-pulse" />
                          <rect x="312" y="40" width="16" height="45" fill="#00c87a" className="animate-pulse" />
                          
                          <circle cx="320" cy="80" r="4" fill="#00E5FF" className="animate-ping" />
                          <text x="330" y="55" fill="#00ff96" fontSize="10" fontFamily="monospace" fontWeight="bold" className="animate-pulse">✓ BOS TRIGGERED</text>
                        </svg>
                      )}

                      {activeLessonId === '1.2' && (
                        <svg className="w-full h-full max-w-sm" viewBox="0 0 400 180">
                          {/* Order Block highlighted area */}
                          <rect x="60" y="90" width="50" height="70" fill="rgba(138, 43, 226, 0.08)" stroke="rgba(138, 43, 226, 0.2)" strokeDasharray="3 3" />
                          <text x="65" y="84" fill="#c72cff" fontSize="9" fontFamily="monospace">BULLISH ORDER BLOCK</text>

                          {/* Red Origin OB Candle */}
                          <line x1="85" y1="170" x2="85" y2="100" stroke="#ff3d5a" strokeWidth="2" />
                          <rect x="75" y="110" width="20" height="40" fill="#ff3d5a" />

                          {/* Impulse Green candles */}
                          <line x1="160" y1="110" x2="160" y2="50" stroke="#00c87a" strokeWidth="2" />
                          <rect x="150" y="60" width="20" height="45" fill="#00c87a" />
                          
                          <line x1="220" y1="70" x2="220" y2="20" stroke="#00c87a" strokeWidth="2" />
                          <rect x="210" y="30" width="20" height="35" fill="#00c87a" />

                          {/* Mitigation arrow returning to block */}
                          <path d="M 230,40 Q 280,70 110,130" fill="none" stroke="#00E5FF" strokeWidth="2" strokeDasharray="4 4" className="animate-pulse" />
                          <path d="M 110,130 L 120,125 M 110,130 L 115,120" stroke="#00E5FF" strokeWidth="2" />
                          <text x="175" y="105" fill="#00E5FF" fontSize="9" fontFamily="monospace" className="animate-pulse">MITIGATION PATH</text>
                        </svg>
                      )}

                      {activeLessonId === '1.3' && (
                        <svg className="w-full h-full max-w-sm" viewBox="0 0 400 180">
                          {/* FVG highlighted box */}
                          <rect x="135" y="60" width="130" height="50" fill="rgba(0,229,255,0.06)" stroke="rgba(0,229,255,0.15)" strokeWidth="1.5" />
                          <text x="145" y="88" fill="#00E5FF" fontSize="10" fontFamily="monospace" className="animate-pulse">FAIR VALUE GAP (FVG)</text>

                          {/* Candle 1 (Red/Green left) */}
                          <line x1="100" y1="170" x2="100" y2="100" stroke="#00c87a" strokeWidth="2" />
                          <rect x="90" y="110" width="20" height="40" fill="#00c87a" />
                          {/* Candle 1 High Wick Tip */}
                          <circle cx="100" cy="100" r="3" fill="#00E5FF" />
                          <line x1="100" y1="100" x2="280" y2="100" stroke="rgba(0,240,255,0.2)" strokeDasharray="3 3" />

                          {/* Candle 2 (Large green impulse in middle) */}
                          <line x1="200" y1="140" x2="200" y2="30" stroke="#00c87a" strokeWidth="2" />
                          <rect x="190" y="45" width="20" height="80" fill="#00c87a" />

                          {/* Candle 3 (Green right) */}
                          <line x1="300" y1="80" x2="300" y2="10" stroke="#00c87a" strokeWidth="2" />
                          <rect x="290" y="25" width="20" height="40" fill="#00c87a" />
                          {/* Candle 3 Low Wick Tip */}
                          <circle cx="300" cy="60" r="3" fill="#00E5FF" />
                          <line x1="300" y1="60" x2="120" y2="60" stroke="rgba(0,240,255,0.2)" strokeDasharray="3 3" />
                        </svg>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 1: REAL MARKET EXAMPLE */}
                {activeStep === 1 && activeLesson && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <h4 className="text-[10px] uppercase font-bold text-[#00E5FF] tracking-widest font-mono">Real Market Example</h4>
                      <p className="text-xs text-[var(--text-secondary)] font-mono leading-relaxed">{activeLesson.marketExampleDesc}</p>
                    </div>

                    {/* Realistic chart mockup using SVG */}
                    <div className="h-48 rounded-lg bg-[#040c14] border border-[#0a1a24] relative p-3 flex flex-col justify-between">
                      <div className="flex justify-between items-center text-[8px] font-mono text-gray-500 select-none">
                        <span>VOLATILITY 75 INDEX // 15m CHART</span>
                        <span className="text-[#00E5FF]">THORIX EDGE CALCULATIONS ACTIVE</span>
                      </div>

                      <svg className="w-full h-full max-h-[140px]" viewBox="0 0 500 120">
                        {/* Candlestick series mock */}
                        {/* C1 */}
                        <line x1="50" y1="90" x2="50" y2="60" stroke="#ff3d5a" strokeWidth="1.5" />
                        <rect x="44" y="65" width="12" height="20" fill="#ff3d5a" />

                        {/* C2 */}
                        <line x1="100" y1="100" x2="100" y2="70" stroke="#ff3d5a" strokeWidth="1.5" />
                        <rect x="94" y="75" width="12" height="20" fill="#ff3d5a" />

                        {/* C3 (OB candle at base) */}
                        <line x1="150" y1="110" x2="150" y2="80" stroke="#ff3d5a" strokeWidth="1.5" />
                        <rect x="144" y="85" width="12" height="20" fill="#ff3d5a" />
                        {activeLessonId === '1.2' && (
                          <rect x="141" y="82" width="18" height="26" fill="none" stroke="#c72cff" strokeWidth="1.5" strokeDasharray="3 3" />
                        )}

                        {/* C4 (impulsive breakout) */}
                        <line x1="200" y1="90" x2="200" y2="30" stroke="#00c87a" strokeWidth="1.5" />
                        <rect x="194" y="40" width="12" height="40" fill="#00c87a" />
                        
                        {/* C5 */}
                        <line x1="250" y1="70" x2="250" y2="10" stroke="#00c87a" strokeWidth="1.5" />
                        <rect x="244" y="20" width="12" height="45" fill="#00c87a" />
                        {activeLessonId === '1.3' && (
                          <rect x="206" y="60" width="48" height="25" fill="rgba(0,229,255,0.08)" stroke="#00E5FF" strokeWidth="1" strokeDasharray="2 2" />
                        )}

                        {/* C6 */}
                        <line x1="300" y1="40" x2="300" y2="15" stroke="#ff3d5a" strokeWidth="1.5" />
                        <rect x="294" y="20" width="12" height="15" fill="#ff3d5a" />

                        {/* C7 */}
                        <line x1="350" y1="50" x2="350" y2="10" stroke="#00c87a" strokeWidth="1.5" />
                        <rect x="344" y="15" width="12" height="30" fill="#00c87a" />
                        {activeLessonId === '1.1' && (
                          <>
                            <line x1="244" y1="20" x2="360" y2="20" stroke="rgba(0,229,255,0.5)" strokeWidth="1" strokeDasharray="3 3" />
                            <text x="260" y="16" fill="#00E5FF" fontSize="7" fontFamily="monospace">BOS (Peak Broken)</text>
                          </>
                        )}
                      </svg>
                    </div>
                  </div>
                )}

                {/* STEP 2: INTERACTIVE CLICK CANVAS */}
                {activeStep === 2 && activeLesson && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <h4 className="text-[10px] uppercase font-bold text-[#00E5FF] tracking-widest font-mono">Interactive Exercise</h4>
                      <p className="text-xs text-[var(--text-secondary)] font-mono leading-relaxed">{activeLesson.canvasPrompt}</p>
                    </div>

                    <div className="relative">
                      {/* Interaction SVG Canvas */}
                      <svg 
                        className="w-full h-48 rounded-lg bg-[#040c14] border border-[#0a1a24] cursor-crosshair" 
                        viewBox="0 0 500 180"
                        onClick={handleInteractiveClick}
                      >
                        {/* Candlesticks & Structures */}
                        <line x1="50" y1="140" x2="50" y2="90" stroke="#ff3d5a" strokeWidth="1.5" />
                        <rect x="44" y="100" width="12" height="35" fill="#ff3d5a" />

                        <line x1="110" y1="150" x2="110" y2="110" stroke="#ff3d5a" strokeWidth="1.5" />
                        <rect x="104" y="120" width="12" height="25" fill="#ff3d5a" />

                        <line x1="170" y1="130" x2="170" y2="70" stroke="#00c87a" strokeWidth="1.5" />
                        <rect x="164" y="80" width="12" height="45" fill="#00c87a" />

                        <line x1="230" y1="90" x2="230" y2="30" stroke="#00c87a" strokeWidth="1.5" />
                        <rect x="224" y="40" width="12" height="40" fill="#00c87a" />

                        <line x1="290" y1="80" x2="290" y2="60" stroke="#ff3d5a" strokeWidth="1.5" />
                        <rect x="284" y="65" width="12" height="12" fill="#ff3d5a" />

                        <line x1="350" y1="100" x2="350" y2="40" stroke="#00c87a" strokeWidth="1.5" />
                        <rect x="344" y="50" width="12" height="40" fill="#00c87a" />

                        {/* Concept Guide Lines */}
                        {activeLessonId === '1.1' && (
                          <line x1="224" y1="90" x2="360" y2="90" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                        )}

                        {/* User selection dot */}
                        {canvasSelection && (
                          <circle 
                            cx={canvasSelection.x} 
                            cy={canvasSelection.y} 
                            r="5" 
                            fill={canvasCorrect ? '#00c87a' : '#ff3d5a'} 
                            className="animate-ping"
                          />
                        )}
                      </svg>

                      {/* Success/Error Overlay banners */}
                      {canvasCorrect === true && (
                        <div className="absolute inset-x-0 bottom-0 bg-green-500/10 border-t border-green-500/30 p-2.5 flex items-center justify-between text-xs font-mono rounded-b-lg animate-slide-in">
                          <span className="text-[#00c87a] font-bold">✓ Target Located! Mitigated successfully (+50 XP).</span>
                          <button onClick={nextStep} className="px-3 py-1 bg-[#00c87a] text-white rounded text-[10px] font-bold uppercase">Next Step</button>
                        </div>
                      )}

                      {canvasCorrect === false && (
                        <div className="absolute inset-x-0 bottom-0 bg-red-500/10 border-t border-red-500/30 p-2.5 flex items-center justify-between text-xs font-mono rounded-b-lg animate-slide-in">
                          <span className="text-[#ff3d5a] font-bold">⚠ Position Off Bounds. Review structural guidelines and click again.</span>
                          <button onClick={resetCanvas} className="px-3 py-1 bg-red-500 text-white rounded text-[10px] font-bold uppercase">Retry</button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 3: LIVE TRADING SIMULATOR */}
                {activeStep === 3 && activeLesson && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <h4 className="text-[10px] uppercase font-bold text-[#00E5FF] tracking-widest font-mono">Hands-On Market Simulator</h4>
                      <p className="text-xs text-[var(--text-secondary)] font-mono leading-relaxed">{activeLesson.simulationPrompt}</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                      {/* Left: Simulation Chart */}
                      <div className="md:col-span-8 h-48 rounded-lg bg-[#040c14] border border-[#0a1a24] p-3 flex flex-col justify-between relative overflow-hidden">
                        <div className="flex justify-between items-center text-[8px] font-mono text-gray-500">
                          <span>LIVE TICK STREAM</span>
                          <span className="animate-pulse text-amber-500 uppercase">{simulationStatus}</span>
                        </div>

                        {simulationStatus === 'idle' ? (
                          <div className="flex-1 flex flex-col items-center justify-center text-xs text-gray-500 italic">
                            Set your contract direction and limit target below to launch ticks.
                          </div>
                        ) : (
                          <svg className="w-full h-full max-h-[120px] overflow-visible" viewBox="0 0 300 100">
                            {/* Baseline limit line */}
                            {simulationLimitPrice && (
                              <line 
                                x1="0" 
                                y1={100 - (simulationLimitPrice - 90) * 5} 
                                x2="300" 
                                y2={100 - (simulationLimitPrice - 90) * 5} 
                                stroke="#00E5FF" 
                                strokeWidth="1" 
                                strokeDasharray="3 3" 
                              />
                            )}

                            {/* Line graph of ticks */}
                            <path 
                              d={`M ${simulationTicks.slice(0, simulationIndex + 1).map((val, idx) => {
                                const x = (idx / 25) * 300;
                                const y = 100 - (val - 90) * 5;
                                return `${x},${y}`;
                              }).join(' L ')}`}
                              fill="none"
                              stroke={simulationStatus === 'success' ? '#00c87a' : simulationStatus === 'failed' ? '#ff3d5a' : '#8a2be2'}
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                          </svg>
                        )}
                      </div>

                      {/* Right: Simulation Controls / Log */}
                      <div className="md:col-span-4 flex flex-col justify-between gap-3 min-h-[192px]">
                        {simulationStatus === 'idle' ? (
                          <div className="space-y-3 flex-1 flex flex-col justify-center">
                            <button
                              onClick={() => startSimulation('BUY', 98.50)}
                              className="w-full py-2.5 bg-[#00c87a] hover:bg-[#00c87a]/85 text-white font-bold rounded text-xs font-[Rajdhani,sans-serif] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-[#00c87a]/10"
                            >
                              <Play size={12} /> Limit Buy at $98.50
                            </button>
                            <button
                              onClick={() => startSimulation('SELL', 101.50)}
                              className="w-full py-2.5 bg-[#ff3d5a] hover:bg-[#ff3d5a]/85 text-white font-bold rounded text-xs font-[Rajdhani,sans-serif] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-[#ff3d5a]/10"
                            >
                              <Play size={12} /> Limit Sell at $101.50
                            </button>
                          </div>
                        ) : (
                          <div className="flex-1 bg-black/40 border border-white/5 p-2 rounded flex flex-col justify-between min-h-[140px]">
                            <div className="overflow-y-auto space-y-1 max-h-[110px] text-[8px] font-mono text-gray-400 custom-scrollbar">
                              {simulationLogs.map((log, lIdx) => (
                                <div key={lIdx} className="leading-snug">{log}</div>
                              ))}
                            </div>
                            
                            {(simulationStatus === 'success' || simulationStatus === 'failed') && (
                              <button
                                onClick={resetSimulation}
                                className="w-full py-1.5 bg-white/5 hover:bg-white/10 text-white rounded text-[10px] uppercase font-bold tracking-wider font-mono border border-white/10 flex items-center justify-center gap-1 mt-2"
                              >
                                <RotateCcw size={10} /> Reset Simulation
                              </button>
                            )}
                          </div>
                        )}

                        {simulationStatus === 'success' && (
                          <button 
                            onClick={nextStep} 
                            className="w-full py-2 bg-[#00c87a] hover:bg-[#00c87a]/85 text-white rounded text-xs font-bold uppercase tracking-wider font-[Rajdhani,sans-serif] flex items-center justify-center gap-1"
                          >
                            Proceed <ChevronRight size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 4: QUICK QUIZ */}
                {activeStep === 4 && activeLesson && (
                  <div className="space-y-6">
                    <div className="space-y-1">
                      <h4 className="text-[10px] uppercase font-bold text-[#00E5FF] tracking-widest font-mono">Conceptual Validation Quiz</h4>
                      <p className="text-xs text-gray-500">Resolve all conceptual questions to verify structure awareness.</p>
                    </div>

                    <div className="space-y-4 overflow-y-auto max-h-[260px] pr-1.5 custom-scrollbar">
                      {activeLesson.quiz.map((q, qIdx) => (
                        <div key={qIdx} className="border border-white/5 bg-black/10 dark:bg-white/[0.01] rounded-lg p-3 space-y-2">
                          <h5 className="text-xs font-bold text-white/90 leading-relaxed font-mono">
                            Q{qIdx + 1}: {q.question}
                          </h5>
                          <div className="grid grid-cols-1 gap-2.5">
                            {q.options.map((opt, optIdx) => {
                              const isSelected = quizAnswers[qIdx] === optIdx;
                              const isCorrectOption = optIdx === q.correctIndex;

                              return (
                                <button
                                  key={optIdx}
                                  onClick={() => {
                                    if (!quizSubmitted) selectQuizAnswer(qIdx, optIdx);
                                  }}
                                  className={`w-full text-left p-2.5 rounded text-[11px] leading-relaxed transition-all flex items-center justify-between border ${
                                    quizSubmitted 
                                      ? isCorrectOption
                                        ? 'bg-[#00c87a]/10 border-[#00c87a]/30 text-[#00c87a] font-bold'
                                        : isSelected
                                          ? 'bg-[#ff3d5a]/10 border-[#ff3d5a]/30 text-[#ff3d5a]'
                                          : 'bg-transparent border-white/5 text-gray-500'
                                      : isSelected
                                        ? 'bg-[#00E5FF]/10 border-[#00E5FF]/40 text-[#00E5FF]'
                                        : 'bg-transparent border-white/5 hover:bg-white/5 text-gray-400 hover:text-white'
                                  }`}
                                  disabled={quizSubmitted}
                                >
                                  <span>{opt}</span>
                                  {quizSubmitted && isCorrectOption && <span className="text-[#00c87a] font-bold">✓</span>}
                                </button>
                              );
                            })}
                          </div>
                          
                          {quizSubmitted && (
                            <div className="text-[10px] text-gray-500 italic mt-2 border-t border-white/5 pt-2 font-mono">
                              💡 {q.explanation}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 flex justify-end">
                      {!quizSubmitted ? (
                        <button
                          onClick={handleQuizSubmit}
                          disabled={Object.keys(quizAnswers).length < activeLesson.quiz.length}
                          className="px-6 py-2 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] disabled:opacity-50 disabled:cursor-not-allowed rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors"
                        >
                          Submit Answers
                        </button>
                      ) : (
                        <button
                          onClick={nextStep}
                          className="px-6 py-2 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors"
                        >
                          Proceed to Evaluation
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 5: AI COACH EVALUATION & SUMMARY */}
                {activeStep === 5 && activeLesson && (
                  <div className="space-y-6">
                    <div className="text-center space-y-3 py-4">
                      <CheckCircle size={48} className="text-[#00ff96] mx-auto animate-bounce" />
                      <h4 className="text-xl font-bold font-display text-white uppercase tracking-wider">Lesson Complete!</h4>
                      <p className="text-[11px] text-gray-500 font-mono tracking-widest uppercase">Mitigation criteria fully satisfied</p>
                    </div>

                    {/* AI Coach review box */}
                    <div className="bg-[#00E5FF]/5 border border-[#00E5FF]/25 rounded-xl p-4 flex gap-3.5 items-start">
                      <Sparkles className="text-[#00E5FF] shrink-0 mt-0.5 animate-pulse" size={18} />
                      <div className="space-y-1">
                        <h4 className="text-[10px] uppercase font-bold tracking-wider text-[#00E5FF] font-mono">AI Coach Review Notes</h4>
                        <p className="text-xs text-[var(--text-secondary)] font-mono leading-relaxed">{aiCoachMsg}</p>
                      </div>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-white/5">
                      <button
                        onClick={resetLesson}
                        className="px-4 py-2 bg-white/5 hover:bg-white/10 text-white rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors border border-white/10"
                      >
                        Reset Lesson
                      </button>
                      <button
                        onClick={handleCompleteLesson}
                        className="px-6 py-2 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors"
                      >
                        Claim Rewards & Exit
                      </button>
                    </div>
                  </div>
                )}

                {/* Card footer buttons for simple step controls (Concept/Example) */}
                {activeStep < 2 && (
                  <div className="flex justify-between items-center pt-6 border-t border-white/5 mt-6 shrink-0">
                    <button
                      onClick={prevStep}
                      disabled={activeStep === 0}
                      className="px-4 py-2 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 text-white rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors border border-white/10"
                    >
                      Back
                    </button>
                    <button
                      onClick={nextStep}
                      className="px-6 py-2 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors"
                    >
                      Next Step
                    </button>
                  </div>
                )}

              </div>

            </div>
          )}
        </main>
      </div>

      {/* CERTIFICATE VIEW MODAL */}
      {showCertModal && (
        <div className="fixed inset-0 z-[130] bg-black/90 flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-[#040c14] border border-[#00E5FF]/30 rounded-2xl p-6 md:p-8 max-w-2xl w-full text-center space-y-6 shadow-[0_0_50px_rgba(0,240,255,0.15)] relative">
            
            {/* Decorative corners */}
            <div className="absolute top-4 left-4 w-6 h-6 border-t-2 border-l-2 border-[#00E5FF]/40" />
            <div className="absolute top-4 right-4 w-6 h-6 border-t-2 border-r-2 border-[#00E5FF]/40" />
            <div className="absolute bottom-4 left-4 w-6 h-6 border-b-2 border-l-2 border-[#00E5FF]/40" />
            <div className="absolute bottom-4 right-4 w-6 h-6 border-b-2 border-r-2 border-[#00E5FF]/40" />

            {/* Vector Certificate Border Grid */}
            <div className="border border-white/5 p-6 rounded-xl space-y-6 bg-[#090918]/60 relative">
              
              {/* Certificate Emblem */}
              <div className="w-16 h-16 mx-auto rounded-full bg-gradient-to-tr from-[#00E5FF]/20 to-purple-600/20 border border-[#00E5FF]/40 flex items-center justify-center shadow-[0_0_15px_rgba(0,229,255,0.2)]">
                <GraduationCap size={32} className="text-[#00E5FF]" />
              </div>

              <div className="space-y-1">
                <h2 className="text-2xl font-[Rajdhani,sans-serif] font-bold tracking-widest text-white uppercase">
                  Certificate of Achievement
                </h2>
                <p className="text-[10px] text-gray-500 font-mono tracking-widest uppercase">
                  Thorix Alpha Intelligence Training Lab
                </p>
              </div>

              <p className="text-xs text-gray-400 font-mono max-w-md mx-auto leading-relaxed">
                This document certifies that the operator has audited, practiced, and successfully qualified for the syllabus path:
              </p>

              <div className="py-2.5">
                <span className="text-lg font-bold text-[#00E5FF] tracking-wider uppercase font-[Rajdhani,sans-serif] border-b border-[#00E5FF]/30 px-6 py-1 select-all">
                  {PATHS.find(p => p.id === activePathId)?.name}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto text-xs font-mono pt-4 text-left border-t border-white/5">
                <div>
                  <span className="text-gray-500 block uppercase text-[9px]">Operator ID</span>
                  <span className="text-white font-bold select-all truncate block">{userId || 'LOCAL_STANDALONE'}</span>
                </div>
                <div>
                  <span className="text-gray-500 block uppercase text-[9px]">Date Completed</span>
                  <span className="text-white font-bold block select-all">
                    {certificates[activePathId] 
                      ? new Date(certificates[activePathId].completedAt).toLocaleDateString()
                      : new Date().toLocaleDateString()
                    }
                  </span>
                </div>
              </div>

              {/* Verification Hash */}
              <div className="bg-black/30 border border-white/5 rounded p-2.5 max-w-md mx-auto">
                <span className="text-[8px] text-gray-500 block uppercase font-mono tracking-wider">Verification Hash</span>
                <span className="text-[9px] text-[#00ff96] font-mono font-bold break-all select-all">
                  {certificates[activePathId]?.hash || 'PREVIEW_PENDING_GENERATION_HASH'}
                </span>
              </div>
            </div>

            <div className="flex justify-center gap-3">
              <button
                onClick={() => window.print()}
                className="px-5 py-2 bg-white/5 hover:bg-white/10 text-white rounded-lg text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors border border-white/10"
              >
                Print Certificate
              </button>
              <button
                onClick={() => setShowCertModal(false)}
                className="px-5 py-2 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] rounded-lg text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
