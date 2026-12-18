import * as Sentry from "@sentry/node";
import { nodeProfilingIntegration } from "@sentry/profiling-node";
import "dotenv/config";

if (process.env.NODE_ENV === "production" && process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    integrations: [nodeProfilingIntegration()],
    tracesSampleRate: 0,
    beforeSend(event) {
      if (
        /\/(auth|onboarding|patient|appointments|payment|notifications|socket\.io)(\/|[?#]|$)/.test(
          event.request?.url || "",
        )
      )
        return null;
      delete event.request;
      delete event.user;
      delete event.breadcrumbs;
      // Report a fixed category only. Exception strings, stack contexts and extras
      // can contain submitted data even after request metadata is removed.
      return {
        type: event.type,
        event_id: event.event_id,
        timestamp: event.timestamp,
        level: event.level,
        message: "HealOS server error",
        environment: "production",
      };
    },
  });
}
