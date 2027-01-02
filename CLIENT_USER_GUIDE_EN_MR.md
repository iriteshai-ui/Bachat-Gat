# Bachat Gat ERP v2.0 — Complete Client User & Product Guidance Manual
# बचत गट ईआरपी आवृत्ती २.० — संपूर्ण ग्राहक वापरकर्ता व प्रणाली मार्गदर्शिका

**Document Type / दस्तऐवज प्रकार:** Official Product Walkthrough & Field Reference Guide / अधिकृत प्रणाली व रकाना मार्गदर्शिका  
**Languages / भाषा:** Bilingual — English & Marathi (द्विभाषिक — इंग्रजी व मराठी)  
**Product / प्रणाली:** Multi-Tenant Self Help Group (SHG) ERP SaaS Platform / मल्टी-टेनंट स्वयंसाहाय्यता समूह (बचत गट) ईआरपी सास प्रणाली  
**Version / आवृत्ती:** 2.0 (Mock Data + LocalStorage Release — Supabase RLS Ready)  
**Live URL / वेब पत्ता:** https://iriteshai-ui.github.io/Bachat-Gat/

---

## Table of Contents / अनुक्रमणिका

1. [Product Overview & Architecture / प्रणालीचा आढावा व संरचना](#1-product-overview--architecture--प्रणालीचा-आढावा-व-संरचना)
2. [Three Application Portals / तीन प्रमुख पोर्टल्स](#2-three-application-portals--तीन-प्रमुख-पोर्टल्स)
3. [Roles, Permissions & Demo Login Accounts / भूमिका, अधिकार व डेमो लॉगिन खाती](#3-roles-permissions--demo-login-accounts--भूमिका-अधिकार-व-डेमो-लॉगिन-खाती)
4. [Global Header & Sidebar Controls / मुख्य हेडर व साइडबार नियंत्रणे](#4-global-header--sidebar-controls--मुख्य-हेडर-व-साइडबार-नियंत्रणे)
5. [Platform Admin Menus & Fields / प्लॅटफॉर्म प्रशासन मेनू व रकाने](#5-platform-admin-menus--fields--प्लॅटफॉर्म-प्रशासन-मेनू-व-रकाने)
6. [Administrative ERP Menus & ALL Fields / प्रशासकीय ईआरपी मेनू व सर्व रकाने](#6-administrative-erp-menus--all-fields--प्रशासकीय-ईआरपी-मेनू-व-सर्व-रकाने)
7. [Member Self-Service Portal (`/member`) / सदस्य स्वयं-सेवा पोर्टल](#7-member-self-service-portal-member--सदस्य-स्वयं-सेवा-पोर्टल)
8. [Public Registration Portal (`/register`) / सार्वजनिक नोंदणी पोर्टल](#8-public-registration-portal-register--सार्वजनिक-नोंदणी-पोर्टल)
9. [10 Standard Account Heads & Double-Entry Accounting / १० मानक खाते शीर्षके व दुहेरी-नोंद प्रणाली](#9-10-standard-account-heads--double-entry-accounting--१०-मानक-खाते-शीर्षके-व-दुहेरी-नोंद-प्रणाली)
10. [Standard End-to-End Workflows / दैनंदिन कार्यपद्धती](#10-standard-end-to-end-workflows--दैनंदिन-कार्यपद्धती)
11. [Status Glossary & Validation Rules / स्थिती शब्दकोश व वैधता नियम](#11-status-glossary--validation-rules--स्थिती-शब्दकोश-व-वैधता-नियम)

---

## 1. Product Overview & Architecture / प्रणालीचा आढावा व संरचना

**English:**  
**Bachat Gat ERP** is a commercially scalable, multi-tenant SaaS ERP designed to manage multiple independent federations, NGOs, trusts, and cooperatives that run Self Help Groups (SHGs). Every organization is strictly isolated from all other organizations, while supporting English and Marathi across menus, forms, Unicode data, exports, and printable financial statements.

**मराठी:**  
**बचत गट ईआरपी** ही अनेक स्वतंत्र महासंघ, एनजीओ, ट्रस्ट आणि सहकारी संस्थांसाठी तयार केलेली सुरक्षित मल्टी-टेनंट सास (SaaS) प्रणाली आहे. प्रत्येक संस्थेचा डेटा इतर संस्थांपासून पूर्णपणे स्वतंत्र व सुरक्षित ठेवला जातो. या प्रणालीत सर्व मेनू, फॉर्म, युनिकोड नावे, अहवाल व प्रिंट पत्रके **इंग्रजी व मराठी** अशा दोन्ही भाषांमध्ये उपलब्ध आहेत.

### Tenant Hierarchy / संस्थात्मक स्तर रचना

```text
Platform (प्लॅटफॉर्म)
  └── Organization / Tenant (संस्था) — unique organization_id
        └── Cluster (समूह)
              └── SHG / Bachat Gat (बचत गट)
                    └── Member (सदस्य)
```

### Core Guarantees / प्रणालीची प्रमुख वैशिष्ट्ये

| Feature / वैशिष्ट्य | English Description | मराठी माहिती |
| --- | --- | --- |
| **Strict Data Isolation** | Organization A can never view Organization B's SHGs, members, loans, savings, or reports. | संस्था 'अ' ला संस्था 'ब' चा कोणताही आर्थिक किंवा सदस्य डेटा कधीही दिसत नाही. |
| **Double-Entry Precision** | All money is computed in exact integer paise (₹1 = 100 paise); every posted voucher satisfies `Debit = Credit`. | सर्व आर्थिक गणना अचूक पैशांमध्ये केली जाते; प्रत्येक नोंदवलेल्या व्हाउचरमध्ये `नावे = जमा` असणे अनिवार्य आहे. |
| **Immutable Ledger** | Posted financial entries cannot be silently edited or deleted; corrections use reversing vouchers. | नोंदवलेले आर्थिक व्यवहार थेट बदलता किंवा हटवता येत नाहीत; दुरुस्तीसाठी उलट नोंद (रिव्हर्स) केली जाते. |
| **Configurable RBAC** | Permissions are data-driven by role, action, data scope, and approval amount limit. | वापरकर्त्यांचे अधिकार भूमिका, कृती, कार्यक्षेत्र व रकमेच्या मर्यादेनुसार नियंत्रित केले जातात. |
| **Maker-Checker Policy** | Prevents the creator of a transaction or loan from approving their own entry. | मेकर-चेकर नियमामुळे व्यवहार तयार करणारी व्यक्ती स्वतःच ती नोंद मंजूर करू शकत नाही. |
| **Supabase Ready** | Uses a Repository layer (`MockRepository` ↔ `SupabaseRepository`) ready for PostgreSQL + RLS. | भविष्यात थेट Supabase PostgreSQL व Row Level Security जोडण्यासाठी रिपॉझिटरी रचना तयार आहे. |

> **Demo Notice / डेमो सूचना:** Current release uses Mock Data persisted in browser `LocalStorage` (non-production authentication). Use **Reset Demo Data** in the top amber bar anytime to restore the original seeded dataset.  
> सध्याच्या आवृत्तीत डेमो डेटा ब्राउझरच्या `LocalStorage` मध्ये जतन केला जातो (गैर-उत्पादन लॉगिन). मूळ डेटा परत आणण्यासाठी वरील पिवळ्या पट्टीतील **डेमो डेटा रीसेट करा** बटण वापरा.

---

## 2. Three Application Portals / तीन प्रमुख पोर्टल्स

| Portal / पोर्टल | URL Route | Target Users / वापरकर्ते | Purpose (EN) | उद्देश (मराठी) |
| --- | --- | --- | --- | --- |
| **Landing Page** | `/` | Everyone | Product overview & one-click demo role launcher | प्रणालीची ओळख आणि एक-क्लिक डेमो भूमिका प्रवेश |
| **Login Page** | `/login` | All Users | Demo email/password sign-in + quick demo account list | ईमेल/पासवर्ड लॉगिन व सर्व डेमो खात्यांची यादी |
| **Administrative ERP** | `/app` | Org Admin, Cluster Admin, SHG Admin, Accountant, Treasurer, Secretary, Auditor | Complete operational, financial, reporting, RBAC & configuration suite | दैनंदिन कामकाज, लेखा, अहवाल, अधिकार व सेटिंग्ज |
| **Platform Admin** | `/app/platform` | Platform Super Admin / Support | Tenant onboarding approvals, plans, global settings & system health | नवीन संस्था मंजुरी, सदस्यता योजना व जागतिक सेटिंग्ज |
| **Member Self-Service** | `/member` | SHG Members | Mobile-first private view of own savings, loans, dividends & requests | स्वतःची बचत, कर्ज, लाभांश व विनंत्या पाहण्यासाठी मोबाईल पोर्टल |
| **Public Registration** | `/register` | Public / Applicants (No Login) | Submit new org/SHG/member applications & track status by reference | लॉगिनशिवाय नवीन संस्था/गट/सदस्य अर्ज व स्थिती तपासणी |

---

## 3. Roles, Permissions & Demo Login Accounts / भूमिका, अधिकार व डेमो लॉगिन खाती

**Default Demo Password for ALL accounts / सर्व डेमो खात्यांचा पासवर्ड:** `demo123`

| Role (EN / MR) | Email | Tenant / Scope | Key Rights (EN) | प्रमुख अधिकार (मराठी) |
| --- | --- | --- | --- | --- |
| **Platform Super Admin** / प्लॅटफॉर्म सुपर प्रशासक | `platform@bachatgat.demo` | Platform (All Tenants) | Approve/suspend orgs, manage plans & global settings; no unrestricted tenant financials | संस्था मंजुरी/निलंबन, योजना व सेटिंग्ज; संस्थांचे वैयक्तिक आर्थिक व्यवहार मर्यादित |
| **Organization Admin (Org A)** / संस्था प्रशासक (सह्याद्री) | `admin@sahyadribachat.demo` | Sahyadri Mahasangh (`ORG-SAH-01`) | Full control inside Org A, KYC view, approvals up to ₹10,00,000, reversals, RBAC & custom fields | संस्था 'अ' मध्ये पूर्ण अधिकार, केवायसी पाहणे, मंजुरी, रिव्हर्सल, RBAC व सानुकूल रकाने |
| **Organization Admin (Org B)** / संस्था प्रशासक (विदर्भ) | `admin@vidarbhashg.demo` | Vidarbha Sangh (`ORG-VID-02`) | Full control inside Org B (completely isolated from Org A) | संस्था 'ब' मध्ये पूर्ण अधिकार (संस्था 'अ' पासून पूर्णपणे स्वतंत्र) |
| **Cluster Admin** / समूह प्रशासक | `cluster@sahyadribachat.demo` | Haveli Cluster Only | Manage SHGs/members/savings & loans up to ₹1,00,000 inside assigned cluster | नेमून दिलेल्या समूहापुरते गट, सदस्य, बचत व ₹१ लाखांपर्यंत कर्ज मंजुरी |
| **SHG Admin** / बचत गट प्रशासक | `shg@sahyadribachat.demo` | Pragati SHG Only | Operate single assigned SHG; approve loans/vouchers up to ₹50,000 | केवळ नेमलेल्या बचत गटाचे व्यवस्थापन व ₹५०,००० पर्यंत मंजुरी |
| **Accountant (Maker)** / लेखापाल (मेकर) | `accountant@sahyadribachat.demo` | Whole Org A | Create vouchers, savings, loans, expenses & reports; **cannot self-approve** | व्हाउचर, बचत, कर्ज व खर्च नोंदी तयार करणे; **स्वतः मंजूर करू शकत नाही** |
| **Treasurer (Checker)** / खजिनदार (चेकर) | `treasurer@sahyadribachat.demo` | Whole Org A | Review & approve vouchers/loans up to ₹2,00,000 and expenses up to ₹1,00,000 | व्हाउचर/कर्ज (₹२ लाखांपर्यंत) व खर्च (₹१ लाखांपर्यंत) तपासणी व मंजुरी |
| **Secretary** / सचिव | `secretary@sahyadribachat.demo` | Whole Org A | Manage SHGs, member onboarding & registration approvals | गट/सदस्य नोंदणी आणि अर्ज मंजुरी समन्वय |
| **Auditor (Read-Only)** / लेखापरीक्षक | `auditor@sahyadribachat.demo` | Whole Org A | Read-only view & export of ledger, statements, reports & audit logs | लेजर, पत्रके, अहवाल व ऑडिट नोंदी केवळ पाहणे व डाउनलोड करणे |
| **Member Self-Service** / बचत गट सदस्य | `member@sahyadribachat.demo` | Own Record Only (`M-101-01`) | View own savings, loans, dividends; submit requests; download statements | केवळ स्वतःची बचत, कर्ज, लाभांश पाहणे व विनंत्या सादर करणे |
| **Organization Admin (Org C)** / संस्था प्रशासक (कोकण) | `admin@konkanshg.demo` | Konkan Sangh, Ratnagiri (`ORG-KON-03`) | Full control inside Konkan org (1 cluster, 1 SHG) | कोकण संस्थेमध्ये पूर्ण अधिकार (१ समूह, १ बचत गट) |
| **Bazar Administrator** / बाजार प्रशासक | `bazar@sahyadribachat.demo` | Sahyadri Bazar (`/bazar`) | Categories, pricing, seller/product approvals, purchase/inventory/sales oversight | वर्ग, दर, विक्रेता/उत्पादन मंजुरी, खरेदी/साठा/विक्री देखरेख |
| **Bazar Manager / Checker** / बाजार व्यवस्थापक (चेकर) | `bazar.checker@sahyadribachat.demo` | Sahyadri Bazar | Approve/reject purchase bills created by Purchase Department (maker-checker) | खरेदी विभागाने तयार केलेली खरेदी बिले मंजूर/नाकारणे (मेकर-चेकर) |
| **Purchase Department (Maker)** / खरेदी विभाग (मेकर) | `purchase@sahyadribachat.demo` | Sahyadri Bazar | Create purchase bills, suppliers, goods inward & creditor ledger | खरेदी बिले, पुरवठादार, माल आवक व धनको खाते तयार करणे |
| **Inventory Manager** / साठा व्यवस्थापक | `inventory@sahyadribachat.demo` | Sahyadri Bazar | Stock registers, adjustments, scrap & transfers | साठा नोंदवही, समायोजन, खराब माल व हस्तांतरण |
| **Registered Member Seller** / नोंदणीकृत विक्रेता सदस्या | `shg@sahyadribachat.demo` | Pragati Spices & Masala | Sunita Jadhav's own seller products, stock & orders | सुनिता जाधव यांची स्वतःची उत्पादने, साठा व ऑर्डर |
| **SHG Representative** / बचत गट प्रतिनिधी | `accountant@sahyadribachat.demo` | Pragati SHG | SHG bulk orders & demands on Bazar storefront | बाजारात बचत गटाच्या घाऊक ऑर्डर व मागण्या |
| **Cluster Representative** / समूह प्रतिनिधी | `cluster@sahyadribachat.demo` | Haveli Cluster | Consolidated cluster bulk orders | समूहाच्या एकत्रित घाऊक ऑर्डर |
| **Registered Member Buyer** / नोंदणीकृत सदस्य खरेदीदार | `member@sahyadribachat.demo` | Own Record Only (`M-101-01`) | Bazar storefront, cart & personal orders | बाजार दुकान, कार्ट व वैयक्तिक ऑर्डर |

### Permission Dimensions / अधिकारांचे आयाम

- **Actions / कृती:** `View` (पहा), `Create` (तयार करा), `Edit` (संपादित करा), `Approve` (मंजूर करा), `Reject` (नाकारा), `Delete` (हटवा), `Export` (निर्यात/डाउनलोड), `Print` (प्रिंट), `Configure` (संरचना), `Reverse Transaction` (उलट नोंद).
- **Data Scopes / डेटा कार्यक्षेत्र:** `Platform` (संपूर्ण प्लॅटफॉर्म), `Organization` (स्वतःची संस्था), `Cluster` (नेमलेला समूह), `SHG` (नेमलेला बचत गट), `Self` (केवळ स्वतःची नोंद).

---

## 4. Global Header & Sidebar Controls / मुख्य हेडर व साइडबार नियंत्रणे

| Control / नियंत्रण | Location / स्थान | Function (EN) | कार्य (मराठी) |
| --- | --- | --- | --- |
| **Demo Banner & Reset Demo Data** | Top Amber Strip | Shows non-production demo notice; restores original seeded database. | डेमो सूचना दाखवते आणि सर्व डेटा मूळ स्थितीत रीसेट करते. |
| **Demo Mode + Organization Switcher** | Top Header | Demo Mode is OFF by default and the switcher is locked to your own organization. Turn Demo Mode ON only to explore other organizations in a demo (warning banner shown). | डेमो मोड मूलतः बंद असतो व स्विचर स्वतःच्या संस्थेपुरता मर्यादित असतो. डेमोसाठीच डेमो मोड चालू करा (इशारा पट्टी दिसते). |
| **Active Role Switcher** | Top Header Left | Visible only when Demo Mode is ON; previews permissions & data scoping across roles. | फक्त डेमो मोड चालू असताना दिसतो; विविध भूमिकांचे अधिकार व कार्यक्षेत्र तपासण्यासाठी. |
| **Language Toggle (`EN` / `मराठी`)** | Top Header Right | Switches entire UI, forms, chart labels, dates, and reports between English and Marathi. | संपूर्ण प्रणालीची भाषा इंग्रजी व मराठीमध्ये बदलते. |
| **Notifications Bell** | Top Header Right | Displays unread alerts (pending approvals, EMI reminders, new org apps) with **Mark all read**. | प्रलंबित मंजुरी, हप्ता स्मरणपत्रे व नवीन अर्जांच्या सूचना दाखवते. |
| **User Profile Badge & Sign Out** | Top Header Right | Shows logged-in user name, active role badge, and logs out to `/`. | वापरकर्त्याचे नाव, सक्रिय भूमिका आणि लॉगआउट बटण. |
| **Sidebar Quick Links & Collapse** | Left Sidebar Bottom | Jump to Member Portal (`/member`) or Public Portal (`/register`); collapse sidebar for wider tables. | सदस्य/सार्वजनिक पोर्टलवर जाण्यासाठी व साइडबार लहान करण्यासाठी. |

---

## 5. Platform Admin Menus & Fields / प्लॅटफॉर्म प्रशासन मेनू व रकाने

*(Visible when logged in as Platform Super Admin in Platform Mode)*

### 5.1 Platform Overview / प्लॅटफॉर्म आढावा (`/app/platform`)
- **KPI Cards:** Active Tenants (सक्रिय संस्था), Pending Applications (प्रलंबित अर्ज), Total Clusters / SHGs (एकूण समूह / बचत गट), Total Registered Members (एकूण नोंदणीकृत सदस्य).
- **Tenant Usage Statistics Table:** Organization Name/Code/District, Plan Badge, Clusters count, SHGs count, Members count, Status. *(No unauthorized tenant financial data shown.)*
- **System Health & Activity Panel:** Data Engine status, Privacy Boundary badge, Recent Platform Audit Logs.

### 5.2 Tenants & Onboarding / संस्था व नोंदणी मंजुरी (`/app/platform/orgs`)
- **Onboarding Applications Queue:** Lists public applications submitted from `/register/organization` with fields: Organization Name, Reference Number, Status, Contact Person, Mobile, Email, Address/District/State/PIN, Expected Clusters, Expected SHGs.
  - **Actions:** **Approve & Provision** (creates isolated tenant + 10 standard account heads + Trial subscription), **Reject**.
- **Registered Tenant Organizations Table:** Code/Name/Email, District/State, **Subscription Plan** dropdown (Trial / Basic / Standard / Enterprise), Status badge.
  - **Actions:** **Support View** (switch into tenant view), **Suspend / Activate**.

### 5.3 Subscription Plans / सदस्यता योजना (`/app/platform/plans`)
- Displays dynamic plans (**Trial**, **Basic**, **Standard**, **Enterprise**) with Monthly Price (Demo Mode — no payment gateway), quantitative limits (`maxClusters`, `maxShgs`, `maxMembers`, `maxUsers`, `maxCustomFields`), and feature flags (`memberPortal`, `publicRegistration`, `customFields`, `customWorkflows`, `customReports`, `makerChecker`, `consolidatedReports`, `bilingualPrint`, `exportExcelPdf`).

### 5.4 Platform Settings / प्लॅटफॉर्म सेटिंग्ज (`/app/platform/settings`)
| Field (EN) | रकाना (मराठी) | Type / प्रकार | Purpose |
| --- | --- | --- | --- |
| Platform Name (EN) | प्लॅटफॉर्मचे नाव (इंग्रजी) | Text | Global English brand title |
| Platform Name (MR) | प्लॅटफॉर्मचे नाव (मराठी) | Text | Global Marathi brand title |
| Support Email | सहाय्य ईमेल | Email | Platform support contact email |
| Default Language | मूळ भाषा | Dropdown (`en` / `mr`) | Default language for platform |
| Allow Public Org Registration | सार्वजनिक संस्था नोंदणीस परवानगी | Checkbox | Enables/disables `/register/organization` |
| Global Modules | जागतिक मॉड्यूल्स | Checkboxes (6) | Toggles `memberPortal`, `publicRegistration`, `customFields`, `workflows`, `dividends`, `fixedDeposits` |

---

## 6. Administrative ERP Menus & ALL Fields / प्रशासकीय ईआरपी मेनू व सर्व रकाने

### 6.1 Dashboard / डॅशबोर्ड (`/app`)
- **Header Badges:** `Double-Entry Ledger Balanced` (दुहेरी-नोंद लेजर संतुलित) & Active Subscription Plan badge.
- **Quick Buttons:** `Financial Reports`, `New Journal / Voucher`.
- **Financial KPI Cards (4):** Total Member Savings (एकूण सदस्य बचत), Outstanding Loans (थकीत कर्ज), Cash & Bank Balance + Current Period Surplus (रोख व बँक शिल्लक + चालू अतिरिक्त), Fixed Deposits (मुदत ठेव).
- **Count KPI Cards (4):** Clusters (समूह), Active SHGs (सक्रिय बचत गट), Registered Members (नोंदणीकृत सदस्य), Pending Approvals (प्रलंबित मंजुरी).
- **Charts:**
  - **Monthly Savings Chart (April–March) / मासिक बचत आलेख (एप्रिल–मार्च)** — Bar chart by FY month.
  - **Member Loan Account Overview / सदस्य कर्ज खाते आढावा** — Donut/Pie chart of outstanding principal by SHG.
- **Tables & Widgets:** Recent Financial Transactions (6 latest), Subscription Entitlement Usage progress bars (Clusters, SHGs, Members), Cluster Savings & Loan Summary cards.

---

### 6.2 Organization Profile / संस्थेची माहिती (`/app/organization`)
| Field (EN) | रकाना (मराठी) | Editable By | Description |
| --- | --- | --- | --- |
| Organization Name (EN) | संस्थेचे नाव (इंग्रजी) | Org Admin | Official English tenant name (Required) |
| Organization Name (Marathi) | संस्थेचे नाव (मराठी) | Org Admin | Official Marathi Unicode name (Required) |
| Registration Number | नोंदणी क्रमांक | Org Admin | Society/Trust/Federation registration ID (Optional) |
| Contact Person | संपर्क व्यक्ती | Org Admin | Primary administrator name |
| Mobile | मोबाईल क्रमांक | Org Admin | Official contact number |
| Email | ईमेल | Org Admin | Official email address |
| District | जिल्हा | Org Admin | Operating district |
| Default Language | मूळ भाषा | Org Admin | `English` or `Marathi (मराठी)` |
| Address | पत्ता | Org Admin | Full registered office address |
| *Custom Fields* | *सानुकूल रकाने* | Dynamic | Any extra fields added under Customization Engine for `organization` |

---

### 6.3 Cluster Management / समूह व्यवस्थापन (`/app/clusters`)
- **Table Columns:** Code, Cluster Name (EN/MR), Block / District, Coordinator (Name & Mobile), SHGs Count badge, Status.
- **Toolbar:** Search, **Export Excel / CSV**, **Add Cluster** button.
- **Create Cluster Modal Fields / नवीन समूह तयार करा:**

| Field (EN) | रकाना (मराठी) | Required? | Notes |
| --- | --- | --- | --- |
| Cluster Code | समूह कोड | Yes | Short code e.g. `CL-BAR-03` |
| Block | तालुका / ब्लॉक | Yes | Administrative block |
| Cluster Name (English) | समूहाचे नाव (इंग्रजी) | Yes | Display name in English |
| Cluster Name (Marathi) | समूहाचे नाव (मराठी) | Optional | Display name in Marathi Unicode |
| District | जिल्हा | Yes | Pre-filled from organization district |
| Coordinator Name | समन्वयकाचे नाव | Optional | Field coordinator |
| Coordinator Mobile | समन्वयक मोबाईल | Optional | Coordinator contact number |
| *Custom Fields* | *सानुकूल रकाने* | Dynamic | Extra fields configured for `cluster` |

---

### 6.4 SHG Management / बचत गट व्यवस्थापन (`/app/shgs`)
- **Table Columns:** SHG ID, SHG Name + Village + Meeting Day, Cluster, Monthly Savings, Members Count, Interest %, Status.
- **Toolbar:** Search, **Cluster Filter dropdown**, **Export Excel / CSV**, **Register SHG** button.
- **SHG Registration Modal Fields / बचत गट नोंदणी:**

| Field (EN) | रकाना (मराठी) | Required? | Notes |
| --- | --- | --- | --- |
| Cluster | समूह | Yes | Parent cluster selector |
| SHG Code (Org Unique) | बचत गट कोड (अद्वितीय) | Yes | Must be unique inside the organization |
| SHG Name (English) | गटाचे नाव (इंग्रजी) | Yes | English SHG name |
| SHG Name (Marathi) | गटाचे नाव (मराठी) | Optional | Marathi SHG name |
| Village / Ward | गाव / प्रभाग | Yes | Location of SHG |
| Meeting Day | बैठकीचा दिवस | Optional | e.g., `5th of every month` |
| Monthly Savings (₹) | मासिक बचत रक्कम (₹) | Yes | Standard per-member monthly contribution |
| Default Loan Interest (% p.a.) | मूळ कर्ज व्याज दर (% वार्षिक) | Optional | Default annual interest rate (e.g., 12%) |
| Bank Name | बँकेचे नाव | Optional | Linked SHG bank |
| IFSC Code | आयएफएससी कोड | Optional | Branch IFSC |
| *Custom Fields* | *सानुकूल रकाने* | Dynamic | e.g., seeded *Panchasutra Audit Grade* (`A` / `B` / `C`) |

---

### 6.5 Member Management / सदस्य व्यवस्थापन (`/app/members`)
- **Two Tabs / दोन टॅब:**
  1. **Members Directory (सदस्य यादी):** Columns — ID (`memberCode`), Member Name (EN/MR), SHG, Mobile, **KYC (Masked)** (`XXXX-XXXX-4100` for permitted Org Admin, `XXXX-XXXX-****` for restricted roles), Role (`member` / `president` / `secretary` / `treasurer`), Status. Includes Search, **SHG Filter**, **Export CSV**, **Add Member**.
  2. **Pending Applications / Requests (प्रलंबित अर्ज व विनंत्या):** Reviews public applications (`/register/member`) and member portal requests (`/member/requests`) with **Approve** (auto-creates official Member record) or **Reject**.
- **Add SHG Member Modal Fields / सदस्य नोंदणी:**

| Field (EN) | रकाना (मराठी) | Required? | Notes |
| --- | --- | --- | --- |
| SHG | बचत गट | Yes | Assigned SHG |
| Member Code (Org Unique) | सदस्य क्रमांक (अद्वितीय) | Yes | Unique within organization (e.g., `M-101-99`) |
| Full Name (English) | पूर्ण नाव (इंग्रजी) | Yes | English full name |
| Full Name (Marathi) | पूर्ण नाव (मराठी) | Optional | Marathi Unicode name |
| Mobile | मोबाईल क्रमांक | Yes | Member contact number |
| Role in SHG | गटातील पद | Optional | `Member`, `President`, `Secretary`, `Treasurer` |
| Opening Savings (₹) | प्रारंभिक बचत शिल्लक (₹) | Optional | Initial savings carried forward |
| Address | पत्ता | Optional | Residential address |
| Enable Member Self-Service Portal Access | सदस्य पोर्टल प्रवेश सुरू करा | Checkbox | Grants `/member` self-service eligibility |
| *Custom Fields* | *सानुकूल रकाने* | Dynamic | e.g., seeded *Primary Livelihood Activity* (`Tailoring`, `Dairy`, `Farming`, `Food Processing`) |

---

### 6.6 Member Savings / सदस्य बचत (`/app/savings`)
- **Summary Cards (3):** Opening Savings Balance, FY 2026-27 Net Collections, Cumulative Member Savings.
- **Table Columns:** Date, Member, Month (Apr–Mar), Type (`monthly_deposit`, `voluntary_deposit`, `withdrawal`), Payment Mode, Amount (`+` emerald / `-` rose), Status.
- **Record Savings Modal Fields / बचत नोंद करा:**
  *(Automatically creates a balanced double-entry voucher against Account `2001` Member Savings / Deposits.)*

| Field (EN) | रकाना (मराठी) | Options / Notes |
| --- | --- | --- |
| Member | सदस्य | Required — Member code + EN/MR name |
| FY Month | आर्थिक वर्ष महिना | Apr (एप्रि) through Mar (मार्च) |
| Entry Type | नोंदीचा प्रकार | `Monthly Deposit`, `Voluntary Deposit`, `Withdrawal` |
| Amount (₹) | रक्कम (₹) | Must be > 0 |
| Payment Mode | पेमेंट माध्यम | `Cash` (रोख), `Bank` (बँक), `UPI` (यूपीआय) |
| Notes | टीप | Optional remark |

---

### 6.7 Loan Management / कर्ज व्यवस्थापन (`/app/loans`)
- **Table Columns:** Loan No, Member + Purpose, Principal, Outstanding, EMI, Rate (`Flat` / `Red.`), Status, **Action: Record Repayment** (for active loans).
- **Sanction / Apply Loan Modal Fields / कर्ज मंजूर किंवा अर्ज:**
  *(Shows live calculated **Monthly EMI** box before submitting. If Maker-Checker is ON, creates a `pending_approval` request in Approval Workflows.)*

| Field (EN) | रकाना (मराठी) | Notes |
| --- | --- | --- |
| Member | सदस्य | Required |
| Purpose | कर्जाचा उद्देश | e.g., Tailoring, Dairy, Kirana shop (Required) |
| Principal (₹) | मुद्दल (₹) | Loan amount (Required) |
| Interest Rate (% p.a.) | व्याज दर (% वार्षिक) | Defaults to org setting |
| Tenure (Months) | कालावधी (महिने) | Repayment duration |
| Interest Method | व्याज गणना पद्धत | `Reducing Balance` (कमी होणारी शिल्लक) / `Flat Rate` (सरळ व्याज) |
| *Custom Fields* | *सानुकूल रकाने* | Extra fields configured for `loan` |

- **Record Repayment Modal Fields / परतफेड नोंद करा:**
  *(Posts a balanced multi-line split voucher debiting Cash/Bank and crediting `1004` Principal, `4001` Interest Income, and `4002` Penalty. Auto-closes loan when outstanding reaches ₹0.)*
  - **Principal (₹)** / मुद्दल (₹)
  - **Interest (₹)** / व्याज (₹)
  - **Penalty (₹)** / दंड (₹)
  - **Payment Mode** / पेमेंट माध्यम (`UPI`, `Bank`, `Cash`)

---

### 6.8 Ledger & Transactions / लेजर व आर्थिक व्यवहार (`/app/transactions`)
- **Two Tabs / दोन टॅब:**
  1. **Journal Vouchers & Ledger:** Columns — Voucher No, Date, Type, Narration, Amount, Maker, Status, **Action: Reverse** (creates a reversing journal entry; original remains immutable).
  2. **Chart of Accounts (10 Standard + Custom):** Displays Code, Name (EN/MR), Category, Normal Balance, Type (`Standard 10` / `Custom`), plus **Add Custom Account Head** button.
- **New Journal / Voucher Modal Fields:**
  - Transaction Type (`Journal Adjustment`, `Expense`, `Other Receipt`, `Interest Income`, `Savings Deposit`)
  - Payment Mode (`Cash`, `Bank`, `UPI`, `Journal`)
  - Narration / तपशील (Required)
  - Journal Lines table: Account Head selector, **Debit (₹)**, **Credit (₹)**
  - **Live Balance Indicator:** Shows `Dr | Cr` totals and blocks submission unless **Balanced ✓**.
- **Add Custom Account Head Modal Fields:** Account Code (unique), Category (`Asset`, `Liability`, `Equity`, `Income`, `Expense`), Name (English), Name (Marathi).

---

### 6.9 Bank Management / बँक व्यवस्थापन (`/app/banking`)
- **Card Grid View:** Account Name, Bank & Branch, Status, Account Number, IFSC Code, Current Balance (INR).
- **Add Bank Account Modal Fields:** Account Name (Required), Bank Name (Required), Branch, Account Number (Required), IFSC Code (Required), Opening Balance (₹), Account Type (`Savings` / `Current`).

---

### 6.10 Fixed Deposits / मुदत ठेव (`/app/fixed-deposits`)
- **Table Columns:** FD Number, Bank, Principal, Rate %, Maturity Date, Maturity Amount, Status.
- **Open Fixed Deposit Modal Fields:** Bank Name (Required), FD Number (Required), Principal (₹) (Required), Interest Rate (%), Start Date, Maturity Date. Shows **live Projected Maturity Value** using quarterly compounding.

---

### 6.11 Expenses & Other Receipts / खर्च व इतर जमा (`/app/expenses`)
- **Two Tabs / दोन टॅब:**
  1. **Expenses (खर्च):** Columns — Date, Category, Vendor, Description, Amount, Status.
     - **Add Expense Modal Fields:** Category (Required), Vendor Name (Required), Amount (₹) (Required), Mode (`Cash`, `Bank`, `UPI`), Description.
  2. **Other Receipts (इतर जमा):** Columns — Date, Category, Received From, Description, Amount, Status.
     - **Add Other Receipt Modal Fields:** Category (`Admission Fee`, `Late Fine`, `Grant`, `Donation`, `Misc`), Received From (Required), Amount (₹) (Required), Description.

---

### 6.12 Dividend Management / लाभांश व्यवस्थापन (`/app/dividends`)
- **Distribution Cards:** SHG Name, FY, Distribution Date, % of Surplus, Surplus Pool, Total Distributed, Member Count, Per-member payout badges.
- **Compute & Distribute Dividend Modal Fields:** SHG selector, Surplus Amount (₹), Distribute (%). Automatically divides surplus evenly across active SHG members.

---

### 6.13 Financial Reports / आर्थिक अहवाल (`/app/reports`)
- **Header Controls:**
  - **Bilingual Layout checkbox** (`English / मराठी` side-by-side labels!)
  - **Scope Dropdown** (`Consolidated — All SHGs` or filter by a specific SHG)
  - **Print / PDF button** (clean `@media print` layout with org header)
- **Four Report Tabs / चार अहवाल टॅब:**
  1. **3 Primary Financial Statements (३ प्राथमिक आर्थिक पत्रके):**
     - **Balance Sheet / ताळेबंद** (Liabilities & Equity vs Assets, live balanced badge)
     - **Income & Expenditure Statement / उत्पन्न व खर्च पत्रक** (Expenditure + Surplus vs Income)
     - **Receipts & Payments Account / प्राप्ती व शोधन पत्रक** (Receipts vs Payments + Closing Cash & Bank Balance)
  2. **Trial Balance / तेरीज पत्रक:** Code, Account Head, Category, Total Debit, Total Credit, Totals + **Export CSV**.
  3. **Cluster / SHG / Member Consolidated Reports:** Cluster-wise totals (SHGs, Members, Savings, Outstanding Loans) + Member Consolidated Directory + **Export CSV**.
  4. **Custom Report Builder / सानुकूल अहवाल निर्माता:** Data Entity (`members`, `shgs`, `savings`, `loans`, `transactions`, `expenses`), Template Name, toggleable Column chips, **Save Template**, **Export CSV**, and Saved Organization Templates list.

---

### 6.14 Approval Workflows / मंजुरी कार्यप्रवाह (`/app/approvals`)
- Displays pending & completed maker-checker requests for vouchers, expenses, and loans.
- Shows Title, Entity Type badge, Status badge, Summary, Maker Name, Timestamp, Amount.
- **Controls:** **Approve** / **Reject**. If Maker-Checker is ON and the logged-in user created the request, buttons are disabled with a warning banner instructing them to switch to Treasurer or Org Admin.

---

### 6.15 Users & RBAC / वापरकर्ते व अधिकार (`/app/users-roles`)
- **Two Tabs / दोन टॅब:**
  1. **Roles & Permission Rules:** Shows every system & custom role card with Resource, Scope badge, and Action badges.
  2. **Organization Users:** Lists User, Email, Assigned Role badges, Scope Assignments (Clusters / SHGs / Whole Org), Status.
- **Create Custom Role Modal Fields:** Role Code, Data Scope (`Organization`, `Assigned Cluster`, `Assigned SHG`), Name (EN), Name (MR), Description.

---

### 6.16 Customization Engine / सानुकूलन इंजिन (`/app/customization`)
*(Requires Basic plan or higher — automatically gated by Subscription Entitlement Engine.)*
- **Two Tabs / दोन टॅब:**
  1. **Custom Fields Engine:** Columns — Entity badge, Field Key, Label (EN/MR), Field Type, Referenced/Protected badge, Delete button *(blocks deletion of fields already referenced by existing records without migration)*.
     - **Add Custom Field Modal Fields:** Entity (`Member`, `SHG`, `Cluster`, `Loan`, `Transaction`, `Expense`, `Fixed Deposit`, `Organization`), Field Type (`Text`, `Textarea`, `Number`, `Decimal`, `Date`, `Dropdown`, `Checkbox`, `Email`, `Mobile`), Field Key, Label (English), Label (Marathi), Dropdown Options (comma-separated, when type = `dropdown`), Required checkbox.
  2. **Workflow Builder:** Displays sequential approval workflow cards (e.g., Transaction Maker-Checker, Loan Sanction Workflow) showing each Step, Approver Role Code, and `No Self-Approval` badge.

---

### 6.17 Audit Logs / ऑडिट नोंदी (`/app/audit-logs`)
- Immutable chronological activity log showing: **Timestamp**, **Actor Name & Role**, **Action Code**, **Resource**, **Details**, and **Severity** (`info`, `warning`, `security`). Scoped to own organization in tenant mode, or all logs in Platform Mode.

---

### 6.18 System Settings / प्रणाली सेटिंग्ज (`/app/settings`)
| Setting (EN) | सेटिंग (मराठी) | Purpose |
| --- | --- | --- |
| Enable Maker-Checker workflow | मेकर-चेकर नियम सुरू करा | Prevents self-approval of vouchers & loans |
| Enable Member Self-Service Portal | सदस्य पोर्टल सुरू करा | Controls `/member` access for this organization |
| Default Loan Interest (% p.a.) | मूळ कर्ज व्याज दर (% वार्षिक) | Pre-fills new loan applications |
| Interest Method | व्याज गणना पद्धत | `Reducing Balance` or `Flat Rate` |
| Monthly Savings Target (₹) | मासिक बचत लक्ष्य (₹) | Organization-wide target contribution |

---

## 7. Member Self-Service Portal (`/member`) / सदस्य स्वयं-सेवा पोर्टल

Mobile-first portal with bottom navigation bar on phones and top sub-nav on desktops. **Strict privacy:** Members can only view their own records.

| Screen / पृष्ठ | Route | Visible Information & Fields (EN / MR) |
| --- | --- | --- |
| **My Dashboard / माझा डॅशबोर्ड** | `/member` | Member Code, Role badge, Name (EN/MR), SHG & Cluster, **Download Statement (CSV)**, **Print Statement**, 4 Summary Cards (Current Savings Balance, Outstanding Loan Principal, Interest Paid, Est. Monthly Interest Payable), Dividend History list. |
| **My Savings / माझी बचत** | `/member/savings` | Total savings balance header, CSV export button, chronological month-by-month deposits & voluntary top-ups with payment mode. |
| **My Loans / माझे कर्ज** | `/member/loans` | Loan cards (Loan No, Purpose, Disbursed Date, Rate, Method, Status, Principal, Outstanding, Monthly EMI, Interest Paid) + Repayment History (Principal/Interest split). |
| **Requests & Docs / विनंत्या व कागदपत्रे** | `/member/requests` | Submit Request Form: **Request Type** (`Apply for Loan` / `Request Profile Update`), **Requested Amount (₹)** (for loans), **Details / Purpose** + **My Submitted Requests** list with Reference Numbers & Status badges. |
| **My Profile / माझी माहिती** | `/member/profile` | Read-only verified info: Member Code, Full Name (EN/MR), Mobile, Masked KYC (`XXXX-XXXX-****`), SHG, Joined Date, Address. |

---

## 8. Public Registration Portal (`/register`) / सार्वजनिक नोंदणी पोर्टल

Open without login. **Security principle:** All submissions create **pending applications** for administrator review — never instant active records.

### 8.1 Registration Home (`/register`)
3 entry cards linking to Organization Registration, SHG/Member Application, and Application Tracker.

### 8.2 Register New Organization (`/register/organization`) — All Fields
| Field (EN) | रकाना (मराठी) | Required? |
| --- | --- | --- |
| Organization Name (EN) | संस्थेचे नाव (इंग्रजी) | Yes |
| Organization Name (Marathi) | संस्थेचे नाव (मराठी) | Optional |
| Organization Type | संस्थेचा प्रकार | Dropdown (`Federation`, `NGO`, `Trust`, `Cooperative`) |
| Registration Number | नोंदणी क्रमांक | Optional |
| Contact Person | संपर्क व्यक्ती | Yes |
| Mobile | मोबाईल क्रमांक | Yes |
| Email | ईमेल | Yes |
| District | जिल्हा | Yes |
| PIN Code | पिन कोड | Yes |
| Preferred Language | पसंतीची भाषा | Dropdown (`English`, `Marathi`) |
| Expected Clusters | अपेक्षित समूह संख्या | Number |
| Expected SHGs | अपेक्षित बचत गट संख्या | Number |
| Address | पत्ता | Yes |
| Supporting Document | कागदपत्र जोडा (सिम्युलेशन) | File input (simulated metadata) |
| Anti-Abuse Verification | सुरक्षा पडताळणी (डेमो) | Required checkbox |

### 8.3 SHG / Member Application (`/register/member`) — All Fields
- **Application Type:** `Member Registration Request` or `New SHG Registration Request`
- **Select Organization** (dropdown of registered tenants)
- **Full Name / Proposed SHG Name** (Required)
- **Mobile** (Required)
- **Village / Ward** (Required)
- **Anti-Abuse Verification checkbox** (Required)

### 8.4 Track Application Status (`/register/track`)
- Enter **Reference Number + applicant mobile number** (full or last 4 digits) and click **Track**. / संदर्भ क्रमांक व अर्जदाराचा मोबाईल क्रमांक (पूर्ण किंवा शेवटचे ४ अंक) भरा.
- **Sample Seeded Reference Numbers:**
  - `ORG-APP-2026-1042` — Konkan Krishi Mahila Federation (`under_review`)
  - `MEM-APP-2026-4410` — Neha Kulkarni (`submitted`)

---

## 9. 10 Standard Account Heads & Double-Entry Accounting / १० मानक खाते शीर्षके

| Code | Account Head (English) | खाते शीर्षक (मराठी) | Category | Normal Balance | Statement Mapping |
| --- | --- | --- | --- | --- | --- |
| `1001` | Cash in Hand | रोख शिल्लक | Asset | Debit | Balance Sheet, Receipts & Payments |
| `1002` | Bank Account | बँक खाते | Asset | Debit | Balance Sheet, Receipts & Payments |
| `1003` | Fixed Deposit | मुदत ठेव | Asset | Debit | Balance Sheet |
| `1004` | Member Loans Receivable | सदस्य कर्ज येणे | Asset | Debit | Balance Sheet |
| `2001` | Member Savings / Deposits | सदस्य बचत ठेव | Liability | Credit | Balance Sheet |
| `2002` | External / Bank Loan Payable | बँक कर्ज देणे | Liability | Credit | Balance Sheet |
| `3001` | Reserve Fund / Surplus | राखीव निधी / अतिरिक्त | Equity | Credit | Balance Sheet |
| `4001` | Interest Income on Loans | कर्ज व्याज उत्पन्न | Income | Credit | Income & Expenditure, Receipts & Payments |
| `4002` | Other Receipts / Fees / Fines | इतर जमा / शुल्क / दंड | Income | Credit | Income & Expenditure, Receipts & Payments |
| `5001` | Administrative & Operating Expenses | प्रशासकीय व संचालन खर्च | Expense | Debit | Income & Expenditure, Receipts & Payments |

---

## 10. Standard End-to-End Workflows / दैनंदिन कार्यपद्धती

1. **Tenant Onboarding / नवीन संस्था नोंदणी:**  
   Applicant submits `/register/organization` → receives reference `ORG-APP-2026-XXXX` → Platform Admin approves under `/app/platform/orgs` → new isolated org is created with all 10 standard account heads.
2. **Hierarchy Setup / रचना उभारणी:**  
   Org Admin configures **Organization Profile** → adds **Clusters** → registers **SHGs** → adds **Members** (or approves pending public member requests).
3. **Monthly Savings & Double-Entry Posting / मासिक बचत:**  
   Accountant/SHG Admin records savings under `/app/savings` → ledger automatically debits Cash/Bank (`1001`/`1002`) and credits Member Savings (`2001`).
4. **Loan Lifecycle & Maker-Checker / कर्ज प्रक्रिया:**  
   Accountant creates loan → sent to `/app/approvals` → **Treasurer/Admin** approves (self-approval blocked) → Repayments split Principal (`1004`), Interest (`4001`), and Penalty (`4002`) automatically.
5. **Financial Close & Bilingual Reporting / आर्थिक पत्रके व ऑडिट:**  
   Auditor/Admin checks `/app/reports` → verifies Balance Sheet & Trial Balance are balanced → toggles **Bilingual Layout** → prints PDF or exports Excel-compatible CSV → inspects `/app/audit-logs`.

---

## 11. Status Glossary & Validation Rules / स्थिती शब्दकोश व वैधता नियम

| Status Key | English | मराठी | Meaning |
| --- | --- | --- | --- |
| `draft` | Draft | मसुदा | Saved internally, not yet submitted |
| `submitted` | Submitted | सादर केलेले | Public or member request awaiting review |
| `under_review` | Under Review | तपासणी सुरू | Actively being verified by administrator |
| `pending_approval` | Pending Approval | मंजुरी प्रलंबित | Waiting for Checker/Approver sign-off |
| `approved` | Approved | मंजूर | Verified and approved |
| `active` | Active | सक्रिय | Live operational record |
| `posted` | Posted | नोंदवलेले | Finalized in immutable double-entry ledger |
| `reversed` | Reversed | उलट केलेले | Offset by a reversing journal voucher |
| `closed` | Closed | बंद | Loan fully repaid or account closed |
| `overdue` | Overdue | थकीत | Payment past due date |
| `matured` | Matured | पूर्ण झालेले | Fixed Deposit reached maturity date |
| `distributed` | Distributed | वाटप झालेले | Dividend allocated to members |
| `suspended` | Suspended | निलंबित | Tenant access temporarily paused |
| `rejected` | Rejected | नाकारलेले | Declined during review/approval |

### Key Validation Rules / प्रमुख वैधता नियम
- **Org-Scoped Uniqueness:** SHG Codes and Member Codes must be unique within the same organization.
- **Double-Entry Rule:** `Total Debits (नावे) === Total Credits (जमा)` and > 0 before any voucher can post.
- **Maker-Checker Rule:** Creators cannot approve their own transactions/loans when Maker-Checker is enabled.
- **Protected Custom Fields:** Fields already referenced by existing records cannot be deleted without migration.
- **Subscription Limits:** Plan quotas dynamically cap Clusters, SHGs, Members, and Custom Fields per tenant.

---

*Prepared for Client Onboarding & Training — Bachat Gat ERP v2.0 (English & Marathi Bilingual Edition).*  
*ग्राहक प्रशिक्षण व प्रणाली वापरासाठी तयार केलेली अधिकृत मार्गदर्शिका — बचत गट ईआरपी आवृत्ती २.०.*


---

## 12. Demo Mode, Data Safety, Backup & Restore / डेमो मोड, डेटा सुरक्षा, बॅकअप व पुनर्स्थापना

### Demo Mode / डेमो मोड
- **EN:** Demo Mode is **OFF by default**. Users see only their own organization, role and scope. Turn Demo Mode ON (top bar) only to explore other roles/organizations in a demo; a warning banner appears and real permissions do not change. Platform Admin and Reset stay locked to real admins.
- **मराठी:** डेमो मोड **मूलतः बंद (OFF)** असतो. वापरकर्त्याला फक्त स्वतःची संस्था, भूमिका व कार्यक्षेत्र दिसते. इतर भूमिका/संस्था दाखवण्यासाठीच वरच्या पट्टीतून डेमो मोड चालू (ON) करा; इशारा पट्टी दिसते व खरे अधिकार बदलत नाहीत.

### Backup & Restore / बॅकअप व पुनर्स्थापना
- **EN:** Org/Platform Admin → **Settings → Data Safety → Download Backup** saves a checksummed JSON file of the full database. **Restore** validates the file, shows a preview (date, organizations, record counts), asks for confirmation, and automatically downloads a backup of current data before replacing it. Reset Demo Data also downloads a backup first. Keep backup files safe — they contain all demo data.
- **मराठी:** संस्था/प्लॅटफॉर्म प्रशासक → **Settings → Data Safety → Download Backup** ने संपूर्ण डेटाबेसची तपासणी-चिन्हासह JSON फाइल मिळते. **Restore** करताना फाइल तपासली जाते, पूर्वावलोकन (तारीख, संस्था, नोंदींची संख्या) दाखवले जाते, खात्री विचारली जाते व सध्याचा डेटा आधी आपोआप बॅकअप म्हणून उतरवला जातो. Reset Demo Data पूर्वीही बॅकअप आपोआप उतरतो.

### Data Safety Warning / डेटा सुरक्षा इशारा
- **EN:** Demo data is stored **only in this browser** (LocalStorage). It does not sync between devices or users and is lost if browser data is cleared. Download backups regularly. **Do not enter real member, KYC or financial data until the backend is live.** If data is damaged, a recovery screen offers restore-from-backup instead of deleting silently; if data changes in another tab, you will be warned before overwriting.
- **मराठी:** डेमो डेटा **फक्त या ब्राउझरमध्ये** साठवला जातो. तो इतर उपकरणे/वापरकर्त्यांसोबत जुळत नाही व ब्राउझर डेटा पुसल्यास नाहीसा होतो. नियमित बॅकअप घ्या. **बॅकएंड सुरू होईपर्यंत खरे सदस्य/KYC/आर्थिक तपशील भरू नका.** डेटा खराब झाल्यास तो न पुसता बॅकअपमधून पुनर्स्थापना करण्याचा पर्याय दिसतो; दुसऱ्या टॅबमध्ये डेटा बदलल्यास इशारा मिळतो.

### Application Tracking & Approvals / अर्ज मागोवा व मंजुरी
- **EN:** Tracking an application now needs the **reference plus the applicant mobile number** (full or last 4 digits). Approving an SHG/member registration in Approvals **creates** the SHG/member; member loan and profile requests take effect on approval. Plan features and module switches are enforced; a suspended organization shows a clear blocked message to its users.
- **मराठी:** अर्जाचा मागोवा घेण्यासाठी **संदर्भ क्रमांक व अर्जदाराचा मोबाईल क्रमांक** (पूर्ण किंवा शेवटचे ४ अंक) दोन्ही लागतात. Approvals मध्ये बचत गट/सदस्य नोंदणी मंजूर केल्यावर गट/सदस्य **प्रत्यक्ष तयार** होतो; सदस्य कर्ज व माहिती बदलाचे अर्ज मंजुरीनंतर लागू होतात. योजना वैशिष्ट्ये व मॉड्यूल स्विच लागू होतात; निलंबित संस्थेच्या वापरकर्त्यांना स्पष्ट संदेश दिसतो.
