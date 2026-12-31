// ============================================================
// Future Supabase PostgreSQL Schema & RLS Blueprint for Bachat Gat Bazar
// References existing ERP tables: organizations, clusters, shgs, members,
// profiles, financial_transactions.
// Never expose SUPABASE_SERVICE_ROLE_KEY in frontend code.
// ============================================================

export const BAZAR_SUPABASE_SQL_MIGRATION = `
-- 1. Categories & Units Master
CREATE TABLE IF NOT EXISTS bazar_categories (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  code TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_mr TEXT NOT NULL,
  subcategories JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS bazar_units (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_mr TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true
);

-- 2. Sellers (Linked 1:1 per member within org to ERP members/shgs/clusters)
CREATE TABLE IF NOT EXISTS bazar_sellers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  cluster_id TEXT NOT NULL REFERENCES clusters(id),
  shg_id TEXT NOT NULL REFERENCES shgs(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  business_name_en TEXT NOT NULL,
  business_name_mr TEXT NOT NULL,
  gst_number TEXT,
  registration_date DATE NOT NULL,
  approval_status TEXT NOT NULL CHECK (approval_status IN ('draft','submitted','under_review','approved','rejected')),
  active BOOLEAN NOT NULL DEFAULT false,
  created_by_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, member_id)
);

-- 3. Products & Per-Seller Inventory Ownership
CREATE TABLE IF NOT EXISTS bazar_products (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  seller_id TEXT NOT NULL REFERENCES bazar_sellers(id),
  seller_member_id TEXT NOT NULL REFERENCES members(id),
  seller_shg_id TEXT NOT NULL REFERENCES shgs(id),
  seller_cluster_id TEXT NOT NULL REFERENCES clusters(id),
  category_id TEXT NOT NULL REFERENCES bazar_categories(id),
  item_code TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_mr TEXT NOT NULL,
  group_code TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  unit TEXT NOT NULL,
  weight TEXT NOT NULL,
  sku TEXT NOT NULL,
  barcode TEXT,
  image_url TEXT,
  purchase_rate_paise BIGINT NOT NULL,
  direct_expense_paise BIGINT NOT NULL DEFAULT 0,
  landed_cost_paise BIGINT NOT NULL,
  wholesale_rate_paise BIGINT NOT NULL,
  retail_rate_paise BIGINT NOT NULL,
  mrp_paise BIGINT NOT NULL,
  gst_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  available_qty INTEGER NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  min_stock_qty INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL CHECK (approval_status IN ('draft','submitted','approved','rejected')),
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (organization_id, item_code)
);

-- 4. Suppliers, Purchase Bills (Pages 1 & 7), Formats 1-5
CREATE TABLE IF NOT EXISTS bazar_suppliers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name_en TEXT NOT NULL,
  gst_number TEXT,
  mobile TEXT NOT NULL,
  address TEXT NOT NULL,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS bazar_purchase_bills (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  cluster_id TEXT REFERENCES clusters(id),
  shg_id TEXT REFERENCES shgs(id),
  supplier_id TEXT NOT NULL REFERENCES bazar_suppliers(id),
  serial_number TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  invoice_date DATE NOT NULL,
  purchase_type TEXT NOT NULL CHECK (purchase_type IN ('cash','credit')),
  net_amount_paise BIGINT NOT NULL,
  gst_amount_paise BIGINT NOT NULL,
  gross_amount_paise BIGINT NOT NULL,
  approval_status TEXT NOT NULL CHECK (approval_status IN ('draft','submitted','approved','rejected')),
  stock_posted BOOLEAN NOT NULL DEFAULT false,
  accounting_posted BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (organization_id, supplier_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS bazar_purchase_items (
  id TEXT PRIMARY KEY,
  purchase_bill_id TEXT NOT NULL REFERENCES bazar_purchase_bills(id),
  product_id TEXT REFERENCES bazar_products(id),
  seller_id TEXT REFERENCES bazar_sellers(id),
  item_code TEXT NOT NULL,
  group_code TEXT NOT NULL,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  purchase_rate_paise BIGINT NOT NULL,
  discount_or_scheme_paise BIGINT NOT NULL DEFAULT 0,
  gst_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  gst_amount_paise BIGINT NOT NULL DEFAULT 0,
  total_amount_paise BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS bazar_goods_inward (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), purchase_bill_id TEXT NOT NULL REFERENCES bazar_purchase_bills(id));
CREATE TABLE IF NOT EXISTS bazar_purchase_register (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), purchase_bill_id TEXT NOT NULL REFERENCES bazar_purchase_bills(id));
CREATE TABLE IF NOT EXISTS bazar_stock_movements (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), seller_id TEXT NOT NULL REFERENCES bazar_sellers(id), product_id TEXT NOT NULL REFERENCES bazar_products(id), movement_type TEXT NOT NULL, quantity INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_creditor_transactions (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), supplier_id TEXT NOT NULL REFERENCES bazar_suppliers(id), debit_paise BIGINT NOT NULL DEFAULT 0, credit_paise BIGINT NOT NULL DEFAULT 0);

-- 5. Demands (NOT FOR ACCOUNTING), Orders, Sales Invoices, Returns, Payments, Approvals & Audit
CREATE TABLE IF NOT EXISTS bazar_demands (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), cluster_id TEXT NOT NULL REFERENCES clusters(id), shg_id TEXT NOT NULL REFERENCES shgs(id), serial_number TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_orders (id TEXT PRIMARY KEY, buyer_organization_id TEXT NOT NULL REFERENCES organizations(id), seller_id TEXT NOT NULL REFERENCES bazar_sellers(id), order_number TEXT NOT NULL, order_status TEXT NOT NULL, payment_status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_order_items (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES bazar_orders(id), product_id TEXT NOT NULL REFERENCES bazar_products(id), quantity INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_sales_invoices (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), order_id TEXT NOT NULL REFERENCES bazar_orders(id), invoice_number TEXT NOT NULL, gross_amount_paise BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_sales_items (id TEXT PRIMARY KEY, sales_invoice_id TEXT NOT NULL REFERENCES bazar_sales_invoices(id), product_id TEXT NOT NULL REFERENCES bazar_products(id), quantity INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_sales_returns (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), original_invoice_id TEXT NOT NULL REFERENCES bazar_sales_invoices(id), return_number TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_payments (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), transaction_id TEXT NOT NULL, amount_paise BIGINT NOT NULL, payment_mode TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_approvals (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bazar_audit_logs (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), action TEXT NOT NULL, resource TEXT NOT NULL, entity_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());

-- Enable Row Level Security (RLS) on every tenant Bazar table
-- Example policy template for all tables carrying organization_id:
-- ALTER TABLE bazar_orders ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY bazar_org_isolation ON bazar_orders
--   USING (buyer_organization_id IN (SELECT organization_id FROM organization_memberships WHERE user_id = auth.uid() AND active = true));

-- Storage Buckets:
--   bazar-product-images (authenticated org read, seller upload)
--   bazar-invoices (signed URL access scoped by organization_id)
`;
