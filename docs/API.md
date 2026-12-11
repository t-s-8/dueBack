# Dueback API Contract (v1)

> Canonical HTTP & widget contract for marketplace integrations, the `/embed` shopper widget, and the `/console` operations desk.  
> **Core invariant:** Rules and reference matching decide financial outcomes and deadlines. AI (`src/server/ai`) only extracts references/amounts and compares product evidence.

---

## Authentication & Headers

| Surface | Header | Env Secret / Fallback | Notes |
| :--- | :--- | :--- | :--- |
| **Marketplace / Server APIs** | `x-dueback-key: <key>` *(also accepts `Authorization: Bearer <key>`)* | `DEMO_API_KEY` *(fallback: `REFUNDOS_SECRET` until ShopKart migrates)* | Required on product sync, order ingest, case APIs, and `widget-token`. |
| **Embed Widget APIs** | `Authorization: Bearer <widget_jwt>` | Signed HS256 JWT with `JWT_SECRET` | Issued by `POST /api/v1/widget-token` (or `/api/v1/console/widget-token`). |
| **Operations Console APIs** | `x-console-password: <password>` | `DEMO_CONSOLE_PASSWORD` | Required on all `/api/v1/console/*` endpoints. |

### Embed Iframe Security (`/embed?token=...`)
- **`/embed` CSP header:** `Content-Security-Policy: frame-ancestors 'self' <ALLOWED_ORIGINS>` (parsed from comma-separated `ALLOWED_ORIGINS`, e.g. `http://localhost:3001`).
- **Widget JWT Claims:**
  ```json
  {
    "caseId": "RF-2026-4999",
    "customerId": "CUST-1001",
    "marketplaceId": "MKT-BAZAARNORTH",
    "exp": 1797018000
  }
  ```

### Standard Error Shape
```json
{
  "ok": false,
  "error": "Unauthorized: invalid or missing API key."
}
```

---

## 1. Marketplace / Server Endpoints (`x-dueback-key` or `Authorization: Bearer`)

### `POST /api/v1/products/sync`
Upserts catalog product metadata used by return-photo evidence comparison.

**Request**
```json
{
  "marketplaceId": "MKT-BAZAARNORTH",
  "products": [
    {
      "id": "PROD-LAMP-01",
      "title": "Handloom Brass Desk Lamp",
      "description": "Brushed brass table lamp with woven cotton shade, 220V.",
      "category": "Home Lighting",
      "brand": "Kaveri Studio",
      "priceInr": 4999,
      "imageUrls": ["https://cdn.bazaarnorth.example/products/lamp-01.jpg"],
      "attributes": {
        "color": "Antique Brass",
        "material": "Solid Brass",
        "sku": "KS-LAMP-4999"
      }
    }
  ]
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "syncedCount": 1,
  "productIds": ["PROD-LAMP-01"]
}
```

---

### `POST /api/v1/orders`
Records or updates an order snapshot before/during a refund or return.

**Request**
```json
{
  "order": {
    "id": "ORD-88412",
    "marketplaceId": "MKT-BAZAARNORTH",
    "customerId": "CUST-1001",
    "customerName": "Ananya Deshmukh",
    "customerEmail": "ananya.d@customer.example",
    "sellerId": "SELL-201",
    "sellerName": "Kaveri Studio.example",
    "productId": "PROD-LAMP-01",
    "itemName": "Handloom Brass Desk Lamp",
    "amountInr": 4999,
    "paymentMethod": "upi",
    "status": "cancelled",
    "placedAt": "2026-12-01T09:15:00+05:30",
    "gatewayName": "PayBridge Rail (Simulated)",
    "acquiringBankName": "Indus Merchant Bank (Simulated)",
    "issuingBankName": "Deccan Citizen Bank (Simulated)"
  }
}
```

**Response (`201 Created` / `200 OK`)**
```json
{
  "ok": true,
  "order": {
    "id": "ORD-88412",
    "marketplaceId": "MKT-BAZAARNORTH",
    "customerId": "CUST-1001",
    "customerName": "Ananya Deshmukh",
    "sellerId": "SELL-201",
    "sellerName": "Kaveri Studio.example",
    "productId": "PROD-LAMP-01",
    "itemName": "Handloom Brass Desk Lamp",
    "amountInr": 4999,
    "paymentMethod": "upi",
    "status": "cancelled",
    "placedAt": "2026-12-01T09:15:00+05:30"
  }
}
```

---

### `POST /api/v1/cases`
Opens a return/refund case and runs deterministic break classification.

**Request**
```json
{
  "orderId": "ORD-88412",
  "marketplaceId": "MKT-BAZAARNORTH",
  "customerId": "CUST-1001",
  "customerName": "Ananya Deshmukh",
  "customerEmail": "ananya.d@customer.example",
  "sellerId": "SELL-201",
  "sellerName": "Kaveri Studio.example",
  "productId": "PROD-LAMP-01",
  "itemName": "Handloom Brass Desk Lamp",
  "amountInr": 4999,
  "paymentMethod": "upi",
  "reasonCode": "not_received",
  "phase": "refund",
  "initialEvidenceText": "01 Dec DR Rs 4,999.00 BAZAARNORTH · Seller ref UTR40912883; 0 CR entries."
}
```

**Response (`201 Created`)**
```json
{
  "ok": true,
  "case": {
    "id": "RF-2026-4999",
    "orderId": "ORD-88412",
    "marketplaceId": "MKT-BAZAARNORTH",
    "customerId": "CUST-1001",
    "customerName": "Ananya Deshmukh",
    "customerEmail": "ananya.d@customer.example",
    "sellerId": "SELL-201",
    "sellerName": "Kaveri Studio.example",
    "productId": "PROD-LAMP-01",
    "itemName": "Handloom Brass Desk Lamp",
    "amountInr": 4999,
    "paymentMethod": "upi",
    "reasonCode": "not_received",
    "phase": "refund",
    "status": "break_detected",
    "overdue": false,
    "deadlineAt": "2026-12-13T09:43:00+05:30",
    "version": 1,
    "createdAt": "2026-12-04T10:14:00+05:30",
    "updatedAt": "2026-12-11T09:43:00+05:30",
    "daysElapsed": 7,
    "ruleMatch": {
      "ruleId": "RULE-PNC-04",
      "version": "v2.1",
      "effectiveDate": "2026-04-01",
      "sourceCitation": "RBI Harmonised TAT for Failed Transactions · E-Commerce Settlement Schedule",
      "breakType": "paid_not_credited",
      "holdingParty": "acquiring_bank",
      "contradictionSummary": "Seller ref UTR40912883 fails 12-char NPCI UTR check; zero credit at issuing bank.",
      "deadlineHours": 48
    }
  }
}
```

---

### `GET /api/v1/cases/:id`
Fetches a single `Case` by case ID (`RF-...`).

**Response (`200 OK`)**
```json
{
  "ok": true,
  "case": {
    "id": "RF-2026-4999",
    "orderId": "ORD-88412",
    "status": "break_detected",
    "version": 1
  }
}
```

---

### `GET /api/v1/cases?status=&customerId=&sellerId=&since=`
Lists cases filtered by optional query params:
- `status`: `opened | break_detected | escalated | awaiting_credit | resolved | closed_unresolved`
- `customerId`: exact customer ID filter
- `sellerId`: exact seller ID filter
- `since`: ISO 8601 timestamp (`updatedAt >= since`)

**Response (`200 OK`)**
```json
{
  "ok": true,
  "cases": [],
  "total": 0,
  "serverTime": "2026-12-11T12:00:00.000Z"
}
```

---

### `POST /api/v1/widget-token`
Mints a short-lived signed widget JWT (`caseId`, `customerId`, `marketplaceId`, `exp`) for `/embed`.

> **Aliases & Legacy:**
> - `POST /api/v1/sessions` remains supported as an alias.
> - `POST /api/v1/refunds` is legacy and retained for backward compatibility with ShopKart/CLI.

**Request**
```json
{
  "caseId": "RF-2026-4999",
  "customerId": "CUST-1001"
}
```

**Response (`201 Created`)**
```json
{
  "ok": true,
  "caseId": "RF-2026-4999",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expiresAt": "2026-12-11T12:30:00.000Z",
  "embedUrl": "/embed?token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

---

## 2. Widget / Embed Endpoints (`Authorization: Bearer <widget_jwt>`)

Widget page entry: `GET /embed?token=<widget_jwt>&accent=%231d4ed8`

### `GET /api/v1/embed/cases/:id?since=`
Fetches the shopper-safe case view for the `caseId` bound inside the widget JWT (`since` filters `eventLog` or short-circuits unchanged updates).

**Response (`200 OK`)**
```json
{
  "ok": true,
  "case": {
    "id": "RF-2026-4999",
    "orderId": "ORD-88412",
    "amountInr": 4999,
    "status": "break_detected",
    "threeStates": {
      "initiated": { "done": true, "timestamp": "04 Dec, 10:14 IST", "note": "Cancellation confirmed." },
      "processed": { "done": true, "timestamp": "05 Dec, 14:22 IST", "note": "Short code UTR40912883 logged." },
      "credited": { "done": false, "note": "Zero matching credit posted." }
    },
    "plainLanguageSummary": "Your Rs 4,999 refund was marked paid by the seller on 5 Dec, but the reference code is incomplete and never reached your bank."
  }
}
```

---

### `POST /api/v1/embed/cases/:id/evidence`
Submits customer SMS/statement text or a return photo (max **3 MB** decoded image size). Runs `analyzeEvidence()` (`src/server/ai`) for extraction/comparison, then runs deterministic rules to decide whether the case closes or remains open.

**Request (`bank_sms`)**
```json
{
  "type": "bank_sms",
  "text": "11 Dec CR Rs 4,999.00 REF 634590128841 BAZAARNORTH REFUND"
}
```

**Request (`return_photo`, max 3 MB image)**
```json
{
  "type": "return_photo",
  "imageBase64": "<base64-encoded-jpeg-or-png>",
  "mimeType": "image/jpeg",
  "fileName": "lamp-return-box.jpg"
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "autoResolved": true,
  "evidenceResult": {
    "evidenceId": "EV-1765454400000",
    "caseId": "RF-2026-4999",
    "type": "bank_sms",
    "extractedRef": "634590128841",
    "extractedAmountInr": 4999,
    "signal": "credit_confirmed",
    "confidence": 0.96,
    "summary": "Extracted amount ₹4,999 · reference 634590128841 · credit phrasing present",
    "provider": "fixtures",
    "analyzedAt": "2026-12-11T12:00:00.000Z"
  },
  "case": {
    "id": "RF-2026-4999",
    "status": "resolved",
    "version": 2
  }
}
```

---

## 3. Operations Console Endpoints (`x-console-password`)

All endpoints under `/api/v1/console/*` require `x-console-password: <DEMO_CONSOLE_PASSWORD>`.

### `GET /api/v1/console/cases`
Lists all cases in the operations queue (optional `?status=&breakType=&overdue=`).

**Response (`200 OK`)**
```json
{
  "ok": true,
  "cases": [],
  "total": 3,
  "serverTime": "2026-12-11T12:00:00.000Z"
}
```

---

### `POST /api/v1/console/cases/:id/escalate`
Dispatches the deterministic SLA escalation notice to the holding party and transitions status to `escalated`.

**Request**
```json
{
  "note": "Dispatched to Indus Merchant Bank nodal desk with batch PBG-9921-RF."
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "case": {
    "id": "RF-2026-4999",
    "status": "escalated",
    "version": 2
  }
}
```

---

### `POST /api/v1/console/cases/:id/confirm-credit`
Verifies a 12–22 character alphanumeric NPCI UTR/RRN and resolves the case (`status: "resolved"`). Rejects invalid/truncated references with `422 Unprocessable Entity`.

**Request**
```json
{
  "utr": "634590128841"
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "case": {
    "id": "RF-2026-4999",
    "status": "resolved",
    "overdue": false,
    "version": 3
  }
}
```

---

### `POST /api/v1/console/cases/:id/request-evidence`
Logs an agent request for customer bank SMS or return photo evidence.

**Request**
```json
{
  "evidenceType": "bank_sms",
  "promptNote": "Please upload your issuing bank SMS or statement snippet covering 04–11 Dec."
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "case": {
    "id": "RF-2026-4999",
    "version": 2
  }
}
```

---

### `POST /api/v1/console/cases/:id/set-deadline`
Sets or clears `deadlineAt` (`ISO 8601 | null`) with an audit reason.

**Request**
```json
{
  "deadlineAt": "2026-12-13T18:00:00+05:30",
  "reason": "Extended 48h nodal review window per acquiring bank ack."
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "case": {
    "id": "RF-2026-4999",
    "deadlineAt": "2026-12-13T18:00:00+05:30",
    "version": 2
  }
}
```

---

### `POST /api/v1/console/widget-token`
Mints a widget token from the agent desk using only `{ caseId }` (resolves `customerId` and `marketplaceId` from the stored case).

**Request**
```json
{
  "caseId": "RF-2026-4999"
}
```

**Response (`201 Created`)**
```json
{
  "ok": true,
  "caseId": "RF-2026-4999",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expiresAt": "2026-12-11T12:30:00.000Z",
  "embedUrl": "/embed?token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

---

### `GET /api/v1/console/risk/customers` & `GET /api/v1/console/risk/sellers`
Returns deterministic risk scoring rows (`RiskRow[]`) for customers or sellers.

**Response (`200 OK`)**
```json
{
  "ok": true,
  "rows": [
    {
      "id": "CUST-1001",
      "name": "Ananya Deshmukh",
      "type": "customer",
      "tier": "TRUSTED",
      "score": 92,
      "orders90": 14,
      "refunds90": 1,
      "reasons": ["Low 90-day refund ratio (7.1%)", "Verified statement matches order debit"]
    }
  ]
}
```

---

### `POST /api/v1/console/demo/advance-clock`
Advances the demo clock by `hours` to test SLA deadline expiry and `overdue` transitions.

**Request**
```json
{
  "hours": 49
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "advancedHours": 49,
  "overdueCaseIds": ["RF-2026-4999", "RF-2026-4812"]
}
```

---

### `POST /api/v1/console/demo/reset`
Resets demo cases and risk rows back to seed fixtures.

**Response (`200 OK`)**
```json
{
  "ok": true,
  "resetCount": 3
}
```
