<div align="center">

# HealOS

**An Operating System for Healthcare**

A full-stack hospital management platform built for real clinical workflows — covering every role from patient self-service to emergency trauma care.

[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js)](https://nextjs.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://mongoosejs.com/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-real--time-010101?style=flat-square&logo=socket.io)](https://socket.io/)
[![Turborepo](https://img.shields.io/badge/Turborepo-monorepo-EF4444?style=flat-square&logo=turborepo)](https://turbo.build/)

</div>

---

## Install HealOS Patient

[Download the signed Android APK](https://github.com/Zuhaib-dev/HealOS/releases/latest/download/HealOS-Patient-Android.apk) · [Installation instructions](https://healos-theta.vercel.app/install)

Open the APK on an Android 7.0+ ARM64 phone. Sign in with the verified account you use for the HealOS patient portal.

## What is HealOS?

HealOS is a production-grade hospital information system that unifies every operational layer of a modern hospital into a single, cohesive platform. Rather than stitching together isolated modules, HealOS provides one coherent system where patient admissions, diagnostics, prescriptions, billing, and clinical documentation all share a live data backbone.

**Nine distinct role workspaces. One platform.**

| Role                    | Workspace           | Key workflows                                                           |
| ----------------------- | ------------------- | ----------------------------------------------------------------------- |
| 🏥 **Patient**          | Self-service portal | Book appointments, view records, pay bills, chat                        |
| 🛎 **Receptionist**      | Front desk          | Walk-in registration, appointment scheduling, billing                   |
| 👨‍⚕️ **Doctor**           | Clinical workspace  | Patient rounds, consultations, orders, e-prescriptions, notes           |
| 👩‍⚕️ **Nurse**            | Ward station        | eMAR, vitals, wound care, fluid balance, call bells, handover           |
| 💊 **Pharmacist**       | Dispensary          | Prescription queue, inventory dispensing, medication history            |
| 🧪 **Lab Technician**   | LIS                 | Sample collection, auto-analyzers, result validation, critical callback |
| 🩻 **Radiologist**      | PACS/RIS            | Study worklist, DICOM upload, structured reporting, slot booking        |
| 🚨 **Emergency Doctor** | ED Board            | Triage, ESI acuity, resus bay, trauma cases, ambulance inbound          |
| ⚙️ **Admin**            | Control panel       | Staff management, ward config, system monitoring, broadcast             |

---

## System Architecture

```mermaid
flowchart LR
  Browser["Browser\nRole workspace UI"]
  Mobile["HealOS Patient for Android"]
  Web["Next.js 16\nApp Router + React 19"]
  API["Express API\nREST /api/v1"]
  Socket["Socket.IO\nReal-time events"]
  Mongo[("MongoDB\nMongoose ODM")]
  Pay["Razorpay\nPayments"]
  Mail["Email\nSMTP / Resend"]
  AI["Gemini AI\nClinical assist"]

  Browser --> Web
  Mobile -->|"Authentication, onboarding and patient visits"| API
  Web -->|"JSON + Bearer JWT"| API
  Browser <-->|"Authenticated socket"| Socket
  API --> Mongo
  Socket -. "Same HTTP server" .- API
  API -->|"Payment ops"| Pay
  API -->|"Delivery"| Mail
  API -->|"AI completions"| AI
```

This is a **modular monolith** — not microservices. All domain routes share one Express process and one MongoDB connection. This keeps transaction logic, deployment, and debugging simple while maintaining clean module boundaries through explicit route namespacing.

### Request & Auth Flow

```
Client Request
  → Axios (auto-attaches Bearer JWT)
  → Express: security headers, CORS, rate-limits, body parsing
  → verifyToken: decode JWT → reload User → check token version
  → requireRole: enforce RBAC at the route level
  → Controller: validate inputs → enforce domain rules → persist
  → Mongoose → MongoDB
  → JSON response + (optional) Socket.IO broadcast
```

> [!IMPORTANT]
> The client route guard is a UX convenience. **API authorization on the server is the security boundary.** Review the role and ownership checks for each endpoint before exposing it to a new client.

---

## Repository Layout

```
healos/
├── client/                   Next.js web application (@healos/client)
│   └── src/
│       ├── app/              App Router pages, layouts, Next route handlers
│       ├── components/       Shared UI components + role-specific panels
│       │   ├── admin/        Admin workspace shell + 12 panels
│       │   ├── doctor/       Doctor workspace shell + 9 panels
│       │   ├── emergency/    ED panels
│       │   ├── lab/          LIS panels
│       │   ├── nurse/        Nursing panels
│       │   ├── patient/      Patient portal panels
│       │   ├── pharmacy/     Pharmacy panels
│       │   ├── radiology/    RIS/PACS panels
│       │   └── workspace/    Shared workspace shell (WorkspaceShell)
│       ├── lib/api/          Domain API functions (typed Axios wrappers)
│       ├── lib/socket.ts     Singleton Socket.IO client
│       └── store/            Zustand state (auth, UI)
│
├── mobile-patient/           Expo patient app preview (@healos/mobile-patient)
│   ├── src/                  React Native UI and Express connection check
│   └── ROADMAP.md            Architecture review and delivery milestones
│
├── server/                   Express API server (@healos/server)
│   └── src/
│       ├── routes/           16 domain routers
│       ├── controllers/      Request handling + domain business logic
│       ├── models/           30+ Mongoose schemas with indexes
│       ├── middleware/       JWT/RBAC, rate-limiting, validation, errors
│       ├── utils/            Audit, billing, mail, report, date helpers
│       ├── sockets/          Socket.IO event handlers
│       └── __tests__/        Jest + Supertest + mongodb-memory-server
│
├── packages/shared/          Shared types, constants, Zod validators (@healos/shared)
├── docker-compose.yml        MongoDB, Redis, and containerized services
├── turbo.json                Turborepo task graph + build cache config
└── package.json              npm workspaces root
```

### API Domain Coverage

| Domain router    | Key responsibilities                                                     |
| ---------------- | ------------------------------------------------------------------------ |
| `/auth`          | JWT auth, refresh, Google OAuth, MFA                                     |
| `/appointments`  | Availability engine, slot booking, cancellation                          |
| `/doctor`        | Consultations, orders, prescriptions, rounds                             |
| `/nurse`         | eMAR, vitals, wounds, fluids, call bells, handover                       |
| `/lab`           | Diagnostic orders, sample tracking, result validation, critical findings |
| `/radiology`     | Imaging orders, DICOM uploads, reporting, slot booking                   |
| `/pharmacy`      | Prescription dispensing, inventory management                            |
| `/reception`     | Walk-in registration, same-day scheduling                                |
| `/patient`       | Self-service portal, medical history, messages                           |
| `/emergency`     | Triage board, ESI, resus, ambulance, major incidents                     |
| `/payment`       | Razorpay integration, invoice management                                 |
| `/admin`         | User management, ward config, system settings                            |
| `/ai`            | Gemini-powered clinical documentation assist                             |
| `/notifications` | Real-time notification delivery                                          |
| `/reports`       | Protected diagnostic report file access                                  |
| `/system`        | Health checks, audit logs                                                |

---

## Technology Stack

| Layer                  | Technology                                          |
| ---------------------- | --------------------------------------------------- |
| **Frontend framework** | Next.js 16, React 19, App Router                    |
| **Styling**            | Tailwind CSS 4, Radix UI primitives                 |
| **Animations**         | Motion (Framer Motion)                              |
| **Icons**              | Lucide React                                        |
| **State**              | Zustand (session/UI), TanStack Query (server state) |
| **Forms**              | React Hook Form + Zod                               |
| **HTTP client**        | Axios with interceptors                             |
| **Real-time**          | Socket.IO (server + client)                         |
| **Backend**            | Node.js 20, Express, TypeScript                     |
| **Database**           | MongoDB, Mongoose ODM                               |
| **Validation**         | Zod (shared + server)                               |
| **Auth**               | JWT (access + refresh), NextAuth.js, Google OAuth   |
| **Payments**           | Razorpay                                            |
| **Email**              | SMTP / Gmail API / Resend                           |
| **AI**                 | Google Gemini API                                   |
| **Teleconsult**        | WebRTC + TURN relay (Metered)                       |
| **Monitoring**         | Sentry (client + server)                            |
| **Build system**       | Turborepo + npm workspaces                          |
| **Testing**            | Jest, Supertest, mongodb-memory-server, Cypress     |
| **CI**                 | GitHub Actions                                      |

---

## Quick Start

### Prerequisites

- **Node.js 22.13+ on the 22.x line** and **npm 10+** for the full monorepo, including mobile. See [mobile setup](./mobile-patient/README.md) for other supported Node versions.
- **MongoDB** — local service or a MongoDB Atlas URI
- Docker (optional, for containerized local stack)

### 1. Install

```bash
git clone https://github.com/Zuhaib-dev/healos.git
cd healos
npm ci
```

### 2. Configure

```bash
cp .env.example .env
```

Edit `.env` with your values. At minimum set `MONGODB_URI` and `JWT_SECRET`. For the client, create `client/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5001/api/v1
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

### 3. Start MongoDB

```bash
# Option A — Docker (recommended for local dev)
docker compose up -d mongodb

# Option B — Start your local mongod
mongod
```

### 4. Run

Run npm commands from the repository root. If `pnpm dev` inside a subfolder returns `ERR_PNPM_FETCH_404` for `@healos/shared`, switch back to the root. npm links the local `packages/shared` workspace. No registry credentials are needed for it. For a phone, follow the [wireless Android setup](./mobile-patient/README.md#connect-a-phone-to-express).

```bash
# Start both client and server together
npm run dev

# Or separately
npm run dev:client    # → http://localhost:3000
npm run dev:server    # → http://localhost:5001
```

> The API health endpoint: `GET http://localhost:5001/health`  
> All REST routes: `http://localhost:5001/api/v1/*`

---

## Configuration Reference

> [!CAUTION]
> Never commit real `.env` files. Never use the example JWT secrets in any deployed environment.

| Variable                           | Required  | Purpose                                                 |
| ---------------------------------- | --------- | ------------------------------------------------------- |
| `MONGODB_URI`                      | ✅        | MongoDB connection string                               |
| `JWT_SECRET`                       | ✅        | Access token signing key (use a 64+ char random string) |
| `JWT_REFRESH_SECRET`               | ✅        | Refresh token signing key                               |
| `AUTH_SYNC_SECRET`                 | ✅ prod   | Required by production env validation                   |
| `PORT`                             | —         | API listen port (default: `5001`)                       |
| `CLIENT_URL`                       | —         | Allowed browser origin for CORS                         |
| `NEXT_PUBLIC_API_URL`              | ✅ client | API base URL embedded in Next.js build                  |
| `RAZORPAY_KEY_ID` / `_SECRET`      | optional  | Payment integration                                     |
| `SMTP_*` / `RESEND_API_KEY`        | optional  | Email delivery                                          |
| `AUTH_GOOGLE_ID` / `_SECRET`       | optional  | Google OAuth                                            |
| `GEMINI_API_KEY`                   | optional  | AI clinical documentation                               |
| `IMAGEKIT_*`                       | optional  | Media storage for reports                               |
| `NEXT_PUBLIC_TURN_*` / `METERED_*` | optional  | TURN relay for teleconsultation                         |

> [!TIP]
> `NEXT_PUBLIC_*` variables are embedded in the client bundle **at build time**. Set them before running `next build` for production.

---

## Development Commands

```bash
# Web development (client + server + shared watch)
npm run dev

# Individual workspaces
npm run dev:client
npm run dev:server
npm run dev:mobile       # Expo, opt-in
npm run dev:server:local # Express with isolated local MongoDB for mobile testing
npm run mobile:connect   # Connect a paired Android device to the local API

# Quality checks (run against all workspaces via Turborepo)
npm run typecheck        # tsc --noEmit across all packages
npm run lint             # ESLint across all packages
npm run format:check     # Prettier format check

# Fix and format
npm run lint:fix
npm run format           # Prettier auto-fix

# Build
npm run build            # Web, server and shared package
npm run build:client
npm run build:server
npm run export -w @healos/mobile-patient  # Android and iOS bundles

# Tests
npm run test -w @healos/server
npm test -w @healos/mobile-patient

# Docker services
npm run services:up      # Start all Docker services
npm run services:down

# Target a specific workspace
npm run typecheck -w @healos/server
npm run lint -w @healos/client
```

---

## Domain Logic Highlights

### Appointment Availability Engine

The server validates doctor eligibility, working hours, slot alignment, duration, and remaining daily capacity — computing available intervals from the doctor's configured schedule and comparing against persisted appointments. Walk-in bookings at reception enforce same-day, not-in-the-past rules through the same server-side logic.

### Emergency Triage Board

Active ED cases sort by ESI acuity then arrival time. The pending-work endpoint aggregates case, diagnostic order, consultation, and pharmacy state over a bounded recent window. Result details are blocked until report verification completes.

### Diagnostic & Medication Lifecycle

Diagnostic orders and reports are separate linked records with explicit lifecycle states (`PENDING` → `COLLECTED` → `RESULTED` → `VERIFIED`). Prescriptions, pharmacy dispensing sales, and nurse MAR dose events represent different stages and are stored as distinct records.

### Real-time Events

Socket.IO runs on the same HTTP server as Express. The web client uses cookie-based authentication and refetches API state in response to events. Some events are broadcast beyond user rooms. The patient mobile preview uses HTTP only. The [mobile roadmap](./mobile-patient/ROADMAP.md) covers the recipient checks required before enabling real-time features.

---

## Security & Clinical Data Notes

> [!WARNING]
> This is a software system, not a substitute for clinical governance, local privacy review, or emergency protocols.

- **Server-side authorization is the boundary.** Validate role and resource ownership in the API and test with separate accounts.
- Keep secrets, production patient data, and clinical records out of source control, logs, screenshots, and test fixtures.
- Diagnostic report contents have workflow-specific verification rules — preserve access restrictions when adding readers or export paths.
- All clinical and audit actions are attributed to the authenticated user and persisted in domain records.
- RBAC is enforced at the route level (`requireRole` middleware); broad role access alone does not authorize all operations — controllers enforce additional domain constraints.

---

## Documentation

| Document                                                   | Description                                              |
| ---------------------------------------------------------- | -------------------------------------------------------- |
| [`client/README.md`](./client/README.md)                   | Frontend architecture, source map, component conventions |
| [Mobile setup](./mobile-patient/README.md)                 | Android and iOS preview, environment and checks          |
| [Patient mobile roadmap](./mobile-patient/ROADMAP.md)      | Existing API, privacy gates and implementation plan      |
| [`server/README.md`](./server/README.md)                   | API architecture, models, algorithms, deployment         |
| [`packages/shared/README.md`](./packages/shared/README.md) | Shared types, validators, usage                          |
| [`.env.example`](./.env.example)                           | Full environment variable reference                      |

---

## Author

**Zuhaib Rashid** — Full Stack Developer & Healthcare Systems Architect  
UI/UX Engineering · Real-time Systems · Autonomous Agent Protocols

[GitHub](https://github.com/Zuhaib-dev) · [Portfolio](https://zuhaibrashid.com/) · [LinkedIn](https://www.linkedin.com/in/zuhaib-rashid-661345318/) · [X / Twitter](https://x.com/xuhaib_x9)
