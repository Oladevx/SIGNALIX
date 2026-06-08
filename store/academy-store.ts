import { create } from 'zustand';

// ── Types ──────────────────────────────────────────────────────────────────

export interface AcademyProgress {
  totalXp: number;
  currentLevel: number;
  dailyStreak: number;
  completedLessons: string[];
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface LessonConfig {
  id: string;
  module: number;
  title: string;
  subtitle: string;
  conceptText: string;
  marketExampleDesc: string;
  canvasPrompt: string;
  canvasCorrectX: [number, number]; // Pixel coordinate bounding box
  canvasCorrectY: [number, number];
  simulationPrompt: string;
  simulationChance: number; // 0-1 probability
  quiz: QuizQuestion[];
  xpReward: number;
}

interface AcademyState {
  // Gamification & Progression
  totalXp: number;
  currentLevel: number;
  dailyStreak: number;
  completedLessons: string[];
  loading: boolean;
  activePathId: string;
  achievements: string[];
  certificates: Record<string, { hash: string; completedAt: string }>;

  // Active Lesson Session
  activeLessonId: string | null;
  activeStep: number; // 0: Concept, 1: Real Example, 2: Interactive Canvas, 3: Live Simulation, 4: Quiz, 5: AI Feedback & Summary

  // Step 2: Interactive Canvas State
  canvasSelection: { x: number; y: number } | null;
  canvasCorrect: boolean | null;
  canvasAttempts: number;

  // Step 3: Live Simulation State
  simulationStatus: 'idle' | 'running' | 'success' | 'failed';
  simulationTicks: number[];
  simulationIndex: number;
  simulationPosition: 'BUY' | 'SELL' | null;
  simulationLimitPrice: number | null;
  simulationLogs: string[];

  // Step 4: Quiz State
  quizAnswers: Record<number, number>; // questionIdx -> selectedOptionIdx
  quizSubmitted: boolean;
  quizCorrect: boolean | null;
}

interface AcademyActions {
  // Syncing with DB
  setLoading: (loading: boolean) => void;
  setProgress: (progress: Partial<AcademyProgress>) => void;
  fetchProgress: (supabase: any, userId: string) => Promise<void>;
  fetchAchievements: (supabase: any, userId: string) => Promise<void>;
  fetchCertificates: (supabase: any, userId: string) => Promise<void>;

  // Lesson Workflow
  startLesson: (lessonId: string) => void;
  nextStep: () => void;
  prevStep: () => void;
  setStep: (step: number) => void;
  resetLesson: () => void;
  switchPath: (pathId: string) => void;
  unlockAchievement: (achievementId: string, supabase: any) => Promise<void>;
  generateCertificate: (pathId: string, supabase: any) => Promise<boolean>;

  // Interactive Canvas Interactions
  selectCanvasPoint: (x: number, y: number, lesson: LessonConfig) => void;
  resetCanvas: () => void;

  // Live Simulation Actions
  startSimulation: (direction: 'BUY' | 'SELL', limitPrice: number) => void;
  runSimulationTick: (lesson: LessonConfig, supabase: any) => void;
  resetSimulation: () => void;

  // Quiz Actions
  selectQuizAnswer: (questionIdx: number, optionIdx: number) => void;
  submitQuiz: (lesson: LessonConfig) => void;

  // Completion
  claimLessonRewards: (lesson: LessonConfig, supabase: any) => Promise<boolean>;
  resetStore: () => void;
}

// ── Initial State ──────────────────────────────────────────────────────────

const initialState: AcademyState = {
  totalXp: 0,
  currentLevel: 1,
  dailyStreak: 0,
  completedLessons: [],
  loading: false,
  activePathId: 'smc',
  achievements: [],
  certificates: {},

  activeLessonId: null,
  activeStep: 0,

  canvasSelection: null,
  canvasCorrect: null,
  canvasAttempts: 0,

  simulationStatus: 'idle',
  simulationTicks: [],
  simulationIndex: 0,
  simulationPosition: null,
  simulationLimitPrice: null,
  simulationLogs: [],

  quizAnswers: {},
  quizSubmitted: false,
  quizCorrect: null,
};

// Helper to calculate level based on XP
export const calculateLevel = (xp: number): number => {
  return Math.floor(Math.sqrt(xp / 100)) + 1;
};

// ── Store ──────────────────────────────────────────────────────────────────

export const useAcademyStore = create<AcademyState & AcademyActions>((set, get) => ({
  ...initialState,

  // ── Sync with DB ─────────────────────────────────────────────────────────

  setLoading: (loading) => set({ loading }),

  setProgress: (progress) => set((state) => ({ ...state, ...progress })),

  fetchProgress: async (supabase, userId) => {
    set({ loading: true });
    try {
      // 1. Fetch core progress stats
      const { data: progressData, error: progressError } = await supabase
        .from('academy_progress')
        .select('total_xp, current_level, daily_streak, completed_lessons')
        .eq('user_id', userId)
        .maybeSingle();

      let xp = 0;
      let lvl = 1;
      let streak = 0;
      let completed: string[] = [];

      if (progressError) {
        console.error('[Fetch progress error]', progressError);
      } else if (progressData) {
        xp = progressData.total_xp;
        lvl = progressData.current_level;
        streak = progressData.daily_streak;
        completed = progressData.completed_lessons || [];
      } else {
        // Record doesn't exist, create it
        const newProgress = {
          user_id: userId,
          total_xp: 0,
          current_level: 1,
          daily_streak: 0,
          completed_lessons: [],
          last_active_at: new Date().toISOString()
        };
        await supabase.from('academy_progress').insert(newProgress);
      }

      // 2. Fetch achievements
      const { data: achData } = await supabase
        .from('academy_achievements')
        .select('achievement_id')
        .eq('user_id', userId);
      const userAchievements = achData ? achData.map((a: any) => a.achievement_id) : [];

      // 3. Fetch certificates
      const { data: certData } = await supabase
        .from('academy_certificates')
        .select('path_id, verification_hash, completed_at')
        .eq('user_id', userId);
      const userCertificates: Record<string, { hash: string; completedAt: string }> = {};
      if (certData) {
        certData.forEach((c: any) => {
          userCertificates[c.path_id] = {
            hash: c.verification_hash,
            completedAt: c.completed_at
          };
        });
      }

      set({
        totalXp: xp,
        currentLevel: lvl,
        dailyStreak: streak,
        completedLessons: completed,
        achievements: userAchievements,
        certificates: userCertificates
      });

    } catch (err) {
      console.error('[Fetch Academy Progress Error]', err);
    } finally {
      set({ loading: false });
    }
  },

  // ── Lesson Workflow ──────────────────────────────────────────────────────

  startLesson: (lessonId) => {
    set({
      ...initialState,
      // Retain global stats
      totalXp: get().totalXp,
      currentLevel: get().currentLevel,
      dailyStreak: get().dailyStreak,
      completedLessons: get().completedLessons,
      activePathId: get().activePathId,
      achievements: get().achievements,
      certificates: get().certificates,
      activeLessonId: lessonId,
      activeStep: 0,
    });
  },

  nextStep: () => set((state) => ({ activeStep: Math.min(5, state.activeStep + 1) })),

  prevStep: () => set((state) => ({ activeStep: Math.max(0, state.activeStep - 1) })),

  setStep: (step) => set({ activeStep: step }),

  resetLesson: () => {
    set((state) => ({
      ...initialState,
      totalXp: state.totalXp,
      currentLevel: state.currentLevel,
      dailyStreak: state.dailyStreak,
      completedLessons: state.completedLessons,
      activePathId: state.activePathId,
      achievements: state.achievements,
      certificates: state.certificates,
      activeLessonId: state.activeLessonId,
    }));
  },

  switchPath: (pathId) => set({ activePathId: pathId }),

  unlockAchievement: async (achievementId, supabase) => {
    const { achievements } = get();
    if (achievements.includes(achievementId)) return;

    const nextAchievements = [...achievements, achievementId];
    set({ achievements: nextAchievements });

    try {
      const { data: userData } = await supabase.auth.getUser();
      if (userData?.user) {
        await supabase.from('academy_achievements').upsert({
          user_id: userData.user.id,
          achievement_id: achievementId
        });
      }
    } catch (err) {
      console.error('[Unlock Achievement Error]', err);
    }
  },

  fetchAchievements: async (supabase, userId) => {
    try {
      const { data } = await supabase
        .from('academy_achievements')
        .select('achievement_id')
        .eq('user_id', userId);
      if (data) {
        set({ achievements: data.map((a: any) => a.achievement_id) });
      }
    } catch (e) {
      console.error('[Fetch Achievements Error]', e);
    }
  },

  fetchCertificates: async (supabase, userId) => {
    try {
      const { data } = await supabase
        .from('academy_certificates')
        .select('path_id, verification_hash, completed_at')
        .eq('user_id', userId);
      if (data) {
        const certMap: Record<string, { hash: string; completedAt: string }> = {};
        data.forEach((c: any) => {
          certMap[c.path_id] = {
            hash: c.verification_hash,
            completedAt: c.completed_at
          };
        });
        set({ certificates: certMap });
      }
    } catch (e) {
      console.error('[Fetch Certificates Error]', e);
    }
  },

  generateCertificate: async (pathId, supabase) => {
    try {
      const response = await fetch('/api/academy/certificate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ path_id: pathId })
      });

      const result = await response.json();
      if (result.verified && result.hash) {
        const { certificates } = get();
        set({
          certificates: {
            ...certificates,
            [pathId]: {
              hash: result.hash,
              completedAt: result.completed_at
            }
          }
        });
        return true;
      }
    } catch (e) {
      console.error('[Generate Certificate Error]', e);
    }
    return false;
  },

  // ── Interactive Canvas Actions ───────────────────────────────────────────

  selectCanvasPoint: (x, y, lesson) => {
    const isCorrectX = x >= lesson.canvasCorrectX[0] && x <= lesson.canvasCorrectX[1];
    const isCorrectY = y >= lesson.canvasCorrectY[0] && y <= lesson.canvasCorrectY[1];
    const isCorrect = isCorrectX && isCorrectY;

    set((state) => ({
      canvasSelection: { x, y },
      canvasCorrect: isCorrect,
      canvasAttempts: state.canvasAttempts + 1,
    }));
  },

  resetCanvas: () => set({ canvasSelection: null, canvasCorrect: null }),

  // ── Live Simulation Actions ──────────────────────────────────────────────

  startSimulation: (direction, limitPrice) => {
    // Generate initial price sequence starting around 100
    const startPrice = 100;
    const ticks = [startPrice];
    let price = startPrice;
    
    // Create a series of 25 ticks with slight drift
    for (let i = 0; i < 25; i++) {
      price += (Math.random() - 0.5) * 1.5;
      ticks.push(price);
    }

    set({
      simulationStatus: 'running',
      simulationTicks: ticks,
      simulationIndex: 0,
      simulationPosition: direction,
      simulationLimitPrice: limitPrice,
      simulationLogs: [`System: Waiting for market to trigger limit order at $${limitPrice.toFixed(2)}...`],
    });
  },

  runSimulationTick: (lesson, supabase) => {
    const { simulationStatus, simulationTicks, simulationIndex, simulationPosition, simulationLimitPrice, simulationLogs } = get();
    if (simulationStatus !== 'running') return;

    const currentPrice = simulationTicks[simulationIndex];
    const nextIndex = simulationIndex + 1;

    // Check if simulation runs out of ticks
    if (nextIndex >= simulationTicks.length) {
      set({
        simulationStatus: 'failed',
        simulationLogs: [...simulationLogs, 'System: Time elapsed. Limit order expired without mitigation.'],
      });
      return;
    }

    const newLogs = [...simulationLogs];
    let newStatus: 'idle' | 'running' | 'success' | 'failed' = simulationStatus;

    if (simulationLimitPrice !== null && simulationPosition !== null) {
      const isCallTrigger = simulationPosition === 'BUY' && currentPrice <= simulationLimitPrice;
      const isPutTrigger = simulationPosition === 'SELL' && currentPrice >= simulationLimitPrice;

      if (isCallTrigger || isPutTrigger) {
        newLogs.push(`Mitigation: Limit order triggered at $${currentPrice.toFixed(2)}!`);
        
        // Determine outcome based on lesson probability
        const isSuccess = Math.random() < lesson.simulationChance;
        if (isSuccess) {
          newStatus = 'success';
          newLogs.push(`Target Hit! SMC structure held. Potential profit realized (+100 XP).`);
          
          // Log exercise attempt
          const userId = (supabase.auth?.session?.()?.user?.id) || null;
          if (userId) {
            supabase.from('academy_exercises').insert({
              user_id: userId,
              lesson_id: lesson.id,
              exercise_type: 'simulation',
              attempts: 1,
              is_correct: true,
              xp_awarded: 50,
            }).then();
          }
        } else {
          newStatus = 'failed';
          newLogs.push(`Stop Loss Mitigated. Liquidity sweep breached the structure. review risk levels.`);
        }
      } else {
        newLogs.push(`Tick ${nextIndex}: Spot Price at $${currentPrice.toFixed(2)}`);
      }
    }

    set({
      simulationIndex: nextIndex,
      simulationStatus: newStatus,
      simulationLogs: newLogs,
    });
  },

  resetSimulation: () => set({
    simulationStatus: 'idle',
    simulationTicks: [],
    simulationIndex: 0,
    simulationPosition: null,
    simulationLimitPrice: null,
    simulationLogs: [],
  }),

  // ── Quiz Actions ─────────────────────────────────────────────────────────

  selectQuizAnswer: (questionIdx, optionIdx) => {
    set((state) => ({
      quizAnswers: { ...state.quizAnswers, [questionIdx]: optionIdx },
    }));
  },

  submitQuiz: (lesson) => {
    const { quizAnswers } = get();
    let correctCount = 0;
    
    lesson.quiz.forEach((q, idx) => {
      if (quizAnswers[idx] === q.correctIndex) {
        correctCount++;
      }
    });

    const isCorrect = correctCount === lesson.quiz.length;

    set({
      quizSubmitted: true,
      quizCorrect: isCorrect,
    });
  },

  // ── Completion Actions ───────────────────────────────────────────────────

  claimLessonRewards: async (lesson, supabase) => {
    const { totalXp, currentLevel, completedLessons, dailyStreak, activePathId } = get();
    
    // Check if already completed to prevent double-claiming full rewards
    const isFirstTime = !completedLessons.includes(lesson.id);
    const xpReward = isFirstTime ? lesson.xpReward : Math.floor(lesson.xpReward / 2);
    const nextXp = totalXp + xpReward;
    const nextLevel = calculateLevel(nextXp);
    
    // Append to completed lessons
    const nextCompleted = isFirstTime ? [...completedLessons, lesson.id] : completedLessons;

    // Increment streak
    const nextStreak = dailyStreak === 0 ? 1 : dailyStreak; // simple increments, managed on db

    set({
      totalXp: nextXp,
      currentLevel: nextLevel,
      completedLessons: nextCompleted,
      dailyStreak: nextStreak,
    });

    // Check path completion and unlock badge
    const pathRequirements: Record<string, string[]> = {
      smc: ['1.1', '1.2', '1.3'],
      synthetics: ['2.1', '2.2'],
      risk_mgmt: ['3.1', '3.2']
    };

    const reqs = pathRequirements[activePathId] || [];
    const completedAll = reqs.every(lessonId => nextCompleted.includes(lessonId));

    if (completedAll) {
      const badgeMap: Record<string, string> = {
        smc: 'structure_architect',
        synthetics: 'synthetics_operator',
        risk_mgmt: 'risk_commander'
      };
      const badge = badgeMap[activePathId];
      if (badge) {
        await get().unlockAchievement(badge, supabase);
      }
    }

    try {
      const { data: userData } = await supabase.auth.getUser();
      if (userData?.user) {
        const userId = userData.user.id;

        // Log completion in db
        await supabase
          .from('academy_progress')
          .upsert({
            user_id: userId,
            total_xp: nextXp,
            current_level: nextLevel,
            daily_streak: nextStreak,
            completed_lessons: nextCompleted,
            last_active_at: new Date().toISOString()
          });

        await supabase.from('academy_exercises').insert({
          user_id: userId,
          lesson_id: lesson.id,
          exercise_type: 'lesson_complete',
          attempts: 1,
          is_correct: true,
          xp_awarded: xpReward,
        });

        return nextLevel > currentLevel; // Return if they leveled up
      }
    } catch (err) {
      console.error('[Save Lesson Rewards Error]', err);
    }
    return false;
  },

  resetStore: () => set(initialState),
}));
