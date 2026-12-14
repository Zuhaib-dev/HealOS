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
      return event;
    },
  });
}
