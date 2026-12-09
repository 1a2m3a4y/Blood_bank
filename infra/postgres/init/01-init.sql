-- Enable pgcrypto for gen_random_uuid() across all BloodLink databases
CREATE EXTENSION IF NOT EXISTS pgcrypto;
