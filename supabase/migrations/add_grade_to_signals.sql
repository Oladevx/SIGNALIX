-- Add grade and rejection_reasons columns to the signals table to support Thorix Alpha's Trade Rejection & Grading Engine
ALTER TABLE signals ADD COLUMN IF NOT EXISTS grade TEXT CHECK (grade IN ('A+', 'A', 'B', 'C', 'REJECTED'));
ALTER TABLE signals ADD COLUMN IF NOT EXISTS rejection_reasons TEXT[];
