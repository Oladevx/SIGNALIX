-- Create white_label_configs table for storing prop firm customized configurations
CREATE TABLE IF NOT EXISTS white_label_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  portal_name TEXT NOT NULL DEFAULT 'Thorix Alpha Portal',
  logo_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#00E5FF',
  secondary_color TEXT NOT NULL DEFAULT '#040c14',
  daily_drawdown_limit NUMERIC NOT NULL DEFAULT 5.0,
  max_drawdown_limit NUMERIC NOT NULL DEFAULT 10.0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE white_label_configs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own white_label_config" ON white_label_configs
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own white_label_config" ON white_label_configs
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own white_label_config" ON white_label_configs
  FOR UPDATE USING (auth.uid() = user_id);
