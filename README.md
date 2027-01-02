# Bachat Gat ERP — Multi-Tenant SHG ERP SaaS (PRD v2.0)

A modular, bilingual (**English / मराठी**), multi-tenant ERP SaaS platform for managing Self Help Groups (SHGs / बचत गट), powered by React, TypeScript, Vite, Tailwind CSS, Recharts, TanStack Table, i18next, and a swappable Repository abstraction (`MockRepository` ↔ `SupabaseRepository`).

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

## Three Portals

| Portal | Route | Description |
| --- | --- | --- |
| **Administrative ERP** | `/app` | Full ERP + Platform Admin (`/app/platform`) |
| **Member Self-Service** | `/member` | Mobile-first private view scoped strictly to the logged-in member |
| **Public Registration** | `/register` | No-login org/SHG/member applications + reference status tracker |

## Demo Accounts (Password: `demo123`)

| Role | Email | Scope / Tenant |
| --- | --- | --- |
| Platform Super Admin | `platform@bachatgat.demo` | Platform Mode (no unrestricted tenant financials) |
| Organization Admin (Org A) | `admin@sahyadribachat.demo` | Sahyadri Mahila Bachat Mahasangh (Standard Plan) |
| Organization Admin (Org B) | `admin@vidarbhashg.demo` | Vidarbha Gramin Swayamsahayata Sangh (Basic Plan) |
| Cluster Admin | `cluster@sahyadribachat.demo` | Haveli Cluster only |
| SHG Admin | `shg@sahyadribachat.demo` | Pragati Mahila Bachat Gat only |
| Accountant (Maker) | `accountant@sahyadribachat.demo` | Creates vouchers (cannot self-approve) |
| Treasurer (Checker) | `treasurer@sahyadribachat.demo` | Reviews & approves maker-checker items |
| Secretary | `secretary@sahyadribachat.demo` | SHG/member onboarding & profile approvals |
| Auditor (Read-Only) | `auditor@sahyadribachat.demo` | Statements, ledger, reports & audit logs |
| Organization Admin (Org C) | `admin@konkanshg.demo` | Konkan Sahyadri Mahila Bachat Sangh, Ratnagiri |
| Member Self-Service | `member@sahyadribachat.demo` | Pooja Bhosale (`M-101-01`) — own data only |

### Bachat Gat Bazar Demo Accounts (Password: `demo123`, route `/bazar/login`)

| Role | Email | Scope / Tenant |
| --- | --- | --- |
| Bazar Administrator | `bazar@sahyadribachat.demo` | Full Bazar admin & approvals (Sahyadri) |
| Bazar Manager / Checker | `bazar.checker@sahyadribachat.demo` | Approves/rejects purchase bills created by Purchase Department |
| Purchase Department (Maker) | `purchase@sahyadribachat.demo` | Creates purchase bills, suppliers & creditor ledger |
| Inventory Manager | `inventory@sahyadribachat.demo` | Stock registers, adjustments & transfers |
| Registered Member Seller | `shg@sahyadribachat.demo` | Sunita Jadhav — Pragati Spices & Masala seller (`bsel_2`) |
| SHG Representative | `accountant@sahyadribachat.demo` | Pragati SHG bulk orders & demands |
| Cluster Representative | `cluster@sahyadribachat.demo` | Haveli Cluster bulk orders |
| Registered Member Buyer | `member@sahyadribachat.demo` | Pooja Bhosale (`M-101-01`) — storefront & cart |

## Sample Public Tracking References

- Organization onboarding (pending): `ORG-APP-2026-1042`
- Member registration (pending): `MEM-APP-2026-4410`

## Architecture Highlights

- **Exact Integer-Paise Money Arithmetic** (`src/domain/money.ts`) — eliminates floating-point ledger drift.
- **Double-Entry Accounting Engine** (`src/domain/accounting.ts`) — enforces `sum(debits) === sum(credits)` and includes the 10 standard SHG account heads plus custom heads.
- **3 Primary Financial Statements** — Receipts & Payments, Income & Expenditure, and Balance Sheet derived strictly from posted ledger entries (with bilingual EN/MR print layout & CSV export).
- **Data-Driven RBAC & Maker-Checker** (`src/domain/rbac.ts`) — scope, action, amount limit, sensitive field masking, and self-approval blocking.
- **SaaS Entitlements Engine** (`src/domain/entitlements.ts`) — dynamic plan limits & feature gating.
- **Repository Pattern** (`src/repositories/`) — UI communicates via `AppContext` & `IDataRepository`, ready for drop-in `SupabaseRepository` with PostgreSQL Row Level Security (`organization_id`).

> **Note:** Demo authentication and LocalStorage persistence are strictly non-production. Use the **Reset Demo Data** button in the top amber bar at any time to restore the initial seeded dataset.
