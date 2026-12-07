-- Moneta Fictional Demonstration Seed Data (Development Mode Only)
-- Never execute this script against a live production organization.

INSERT INTO public.organizations (id, name, slug, legal_name, country_code, currency, locale, timezone, fiscal_year_start_month, subscription_tier, is_demo)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Acme Cloud Technologies', 'acme-cloud', 'Acme Cloud Technologies Ltd.', 'US', 'USD', 'en-US', 'America/New_York', 1, 'BUSINESS', TRUE),
  ('22222222-2222-4222-8222-222222222202', 'Nordic Precision GmbH', 'nordic-precision', 'Nordic Precision Engineering GmbH', 'DE', 'EUR', 'de-DE', 'Europe/Berlin', 1, 'ENTERPRISE', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organization_settings (organization_id, allow_self_approval, require_receipt_above_minor, default_payment_terms_days, tax_region_code)
VALUES
  ('11111111-1111-4111-8111-111111111101', FALSE, 2500, 30, 'US-NY'),
  ('22222222-2222-4222-8222-222222222202', FALSE, 1500, 14, 'DE-VAT')
ON CONFLICT (organization_id) DO NOTHING;
