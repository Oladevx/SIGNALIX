-- Create academy_progress table to track gamification stats
CREATE TABLE IF NOT EXISTS academy_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  current_level INTEGER NOT NULL DEFAULT 1,
  total_xp INTEGER NOT NULL DEFAULT 0,
  daily_streak INTEGER NOT NULL DEFAULT 0,
  last_active_at TIMESTAMPTZ DEFAULT now(),
  completed_lessons TEXT[] DEFAULT ARRAY[]::TEXT[],
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Create academy_exercises table to log attempts and scores
CREATE TABLE IF NOT EXISTS academy_exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  exercise_type TEXT NOT NULL, -- 'canvas', 'simulation', 'quiz'
  attempts INTEGER NOT NULL DEFAULT 1,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  xp_awarded INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE academy_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE academy_exercises ENABLE ROW LEVEL SECURITY;

-- Setup RLS Policies for progress tracking
CREATE POLICY "Users can view own academy progress" ON academy_progress
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can update own academy progress" ON academy_progress
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own academy progress" ON academy_progress
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Setup RLS Policies for exercise logging
CREATE POLICY "Users can view own exercises" ON academy_exercises
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own exercises" ON academy_exercises
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Create academy_achievements table
CREATE TABLE IF NOT EXISTS academy_achievements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, achievement_id)
);

-- Create academy_certificates table
CREATE TABLE IF NOT EXISTS academy_certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  path_id TEXT NOT NULL,
  verification_hash TEXT UNIQUE NOT NULL,
  completed_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, path_id)
);

-- Enable RLS
ALTER TABLE academy_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE academy_certificates ENABLE ROW LEVEL SECURITY;

-- Setup RLS Policies for achievements
CREATE POLICY "Users can view own achievements" ON academy_achievements
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own achievements" ON academy_achievements
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Setup RLS Policies for certificates
CREATE POLICY "Users can view own certificates" ON academy_certificates
  FOR SELECT USING (true); -- Allow public select for verification purposes

CREATE POLICY "Users can insert own certificates" ON academy_certificates
  FOR INSERT WITH CHECK (auth.uid() = user_id);
