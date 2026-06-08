-- Create custom_candles table to support custom tick and timeframe series in Thorix Alpha
CREATE TABLE IF NOT EXISTS custom_candles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instrument TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  time BIGINT NOT NULL,
  open NUMERIC NOT NULL,
  high NUMERIC NOT NULL,
  low NUMERIC NOT NULL,
  close NUMERIC NOT NULL,
  volume NUMERIC NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(instrument, timeframe, time)
);

-- Enable RLS policies
ALTER TABLE custom_candles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read of custom_candles" ON custom_candles 
  FOR SELECT USING (true);

CREATE POLICY "Allow service role insertion of custom_candles" ON custom_candles 
  FOR INSERT WITH CHECK (true);
