-- Safe to run again.
CREATE TABLE IF NOT EXISTS papers (
  owner text NOT NULL,              -- SHA-256 of the browser's secret cookie
  id uuid NOT NULL,
  data jsonb NOT NULL,              -- the letter's text, its explanation, questions and reply
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner, id)
);
