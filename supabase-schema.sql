-- profiles table
CREATE TABLE profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  deriv_token TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- signals table
CREATE TABLE signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  strategy TEXT NOT NULL,
  instrument TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('BUY', 'SELL')),
  entry NUMERIC NOT NULL,
  tp NUMERIC NOT NULL,
  sl NUMERIC NOT NULL,
  rr_ratio NUMERIC NOT NULL,
  timeframe TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'HIT_TP', 'HIT_SL')),
  confluence_score NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- trades table
CREATE TABLE trades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  signal_id UUID REFERENCES signals(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('BUY', 'SELL')),
  instrument TEXT NOT NULL,
  entry_price NUMERIC NOT NULL,
  close_price NUMERIC,
  pnl_pips NUMERIC,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  opened_at TIMESTAMPTZ DEFAULT now(),
  closed_at TIMESTAMPTZ
);

-- RLS policies
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE trades ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own profile" ON profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own profile" ON profiles FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can view own signals" ON signals FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own signals" ON signals FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can view own trades" ON trades FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own trades" ON trades FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own trades" ON trades FOR UPDATE USING (auth.uid() = user_id);

-- =========================================================================
-- TOKEN ENCRYPTION & SECURITY (VAULT EQUIVALENT SETUP)
-- =========================================================================
-- To encrypt the deriv_token, we enable the standard pgcrypto extension.
-- Users can encrypt/decrypt tokens symmetrically in Postgres.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Example of how to encrypt column when inserting/updating:
-- UPDATE profiles SET deriv_token = pgp_sym_encrypt('YOUR_TOKEN', 'your_secret_encryption_key') WHERE user_id = auth.uid();
--
-- Example of how to decrypt column when reading:
-- SELECT pgp_sym_decrypt(deriv_token::bytea, 'your_secret_encryption_key') FROM profiles WHERE user_id = auth.uid();
