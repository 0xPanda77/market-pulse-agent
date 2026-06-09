-- Market Pulse Agent — mock data (Phase 3, step 11)

INSERT INTO positions (ticker, shares, avg_buy_price) VALUES
  ('NVDA', 50, 120.00),
  ('AAPL', 30, 180.00),
  ('TSLA', 10, 250.00)
ON CONFLICT DO NOTHING;

INSERT INTO watchlist (ticker, notes, price_target) VALUES
  ('AMD', 'Watching for AI accelerator share gains vs NVDA', 180.00),
  ('MSFT', 'Cloud + Copilot growth story', 500.00),
  ('PLTR', 'High volatility, government contract momentum', 100.00)
ON CONFLICT DO NOTHING;
