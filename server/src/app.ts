import { startPushReceiptChecks } from "./services/mobile-push.service.js";
// ============================================
// HealOS Server — Application Entry Point
// ============================================
import "./config/env.js";
import * as Sentry from "@sentry/node";
import dns from "node:dns";
// Render IPv6 workaround for Nodemailer and other outbound requests
dns.setDefaultResultOrder("ipv4first");

import mongoose from "mongoose";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import compression from "compression";
import { connectDB } from "./config/database.js";
import { envConfig } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { apiRouter } from "./routes/index.js";
import path from "path";
import { API_PREFIX, APP_NAME, APP_VERSION } from "@healos/shared";

// ---------------------------
// Create Express App
// ---------------------------
const app = express();

app.set("trust proxy", 1);
app.use(helmet());

app.use(
  cors({
    origin:
      envConfig.NODE_ENV === "production"
        ? ([envConfig.CLIENT_URL, "http://localhost:3000"].filter(
            Boolean,
          ) as string[])
        : [
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            ...(envConfig.DEV_WEB_ORIGIN ? [envConfig.DEV_WEB_ORIGIN] : []),
          ],
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "Accept",
    ],
  }),
);
app.use(compression());
// Keep request targets, identifiers and query strings out of access logs.
app.use(
  morgan(":method :status :response-time ms", {
    skip: () => envConfig.NODE_ENV === "test",
  }),
);
app.use(
  [
    API_PREFIX + "/auth",
    API_PREFIX + "/onboarding",
    API_PREFIX + "/appointments/book",
    API_PREFIX + "/patient/mobile-profile",
    API_PREFIX + "/patient/mobile-chart",
  ],
  express.json({ limit: "32kb" }),
  express.urlencoded({ extended: false, limit: "32kb" }),
);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Keep report documents private. Other application uploads remain available through
// the existing static handler; reports are streamed by the authenticated report route.
app.use(
  "/uploads",
  (req, res, next) =>
    req.path.startsWith("/reports/")
      ? res.status(404).json({
          success: false,
          message: "Report files require authentication",
        })
      : next(),
  express.static(path.join(process.cwd(), "uploads")),
);

// ---------------------------
// Health Check
// ---------------------------
app.get("/ready", (_req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res
    .set("Cache-Control", "no-store")
    .status(ready ? 200 : 503)
    .json({ success: ready });
});
app.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: `${APP_NAME} v${APP_VERSION} is running`,
    environment: envConfig.NODE_ENV,
    timestamp: new Date().toISOString(),
  });
});

app.get("/debug-sentry", function mainHandler(_req, _res) {
  throw new Error("My first Sentry error!");
});

// ---------------------------
// API Routes
// ---------------------------
app.use(API_PREFIX, apiRouter);

import http from "http";
import { initSocketIO } from "./socket.js";

// ---------------------------
// Error Handling
// ---------------------------
// Sentry error handler must be before any other error middleware and after all controllers
Sentry.setupExpressErrorHandler(app);

app.use(notFoundHandler);
app.use(errorHandler);

// ---------------------------
// Start Server with Socket.IO
// ---------------------------
const server = http.createServer(app);
initSocketIO(server);

const startServer = async () => {
  server.listen(
    { port: envConfig.PORT, host: process.env.HEALOS_BIND_HOST },
    () => {
      console.log(`\n🏥 ${APP_NAME} Server v${APP_VERSION}`);
      console.log(`🌍 Environment: ${envConfig.NODE_ENV}`);
      console.log(`🚀 Server running on: http://localhost:${envConfig.PORT}`);
      console.log(
        `📡 API available at: http://localhost:${envConfig.PORT}${API_PREFIX}`,
      );
      console.log(
        `⚡ Realtime Socket.IO active at: ws://localhost:${envConfig.PORT}`,
      );
      console.log(
        `❤️  Health check: http://localhost:${envConfig.PORT}/health\n`,
      );
    },
  );

  try {
    await connectDB();
    startPushReceiptChecks();
  } catch (error) {
    console.error("⚠️ MongoDB connection warning:", error);
  }
};

if (process.env.NODE_ENV !== "test") {
  startServer();
}

export default app;
