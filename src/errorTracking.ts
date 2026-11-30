import {
  captureException,
  close,
  init,
  linkedErrorsIntegration,
  onUncaughtExceptionIntegration,
  onUnhandledRejectionIntegration,
} from "@sentry/node";
import type { Config } from "./config.js";

export interface ErrorTracker {
  captureError: (error: unknown, route?: string) => void;
  close: () => Promise<void>;
}

export const disabledErrorTracker: ErrorTracker = {
  captureError: () => {},
  close: async () => {},
};

/**
 * Only the errors: the URLs, headers and bodies hold what a visitor searched for and their
 * location, so Sentry collects nothing by itself.
 */
export const createErrorTracker = (
  config: Pick<Config, "SENTRY_DSN" | "SENTRY_ENVIRONMENT" | "SENTRY_RELEASE">,
): ErrorTracker => {
  if (!config.SENTRY_DSN) return disabledErrorTracker;

  init({
    dsn: config.SENTRY_DSN,
    environment: config.SENTRY_ENVIRONMENT,
    release: config.SENTRY_RELEASE,
    defaultIntegrations: false,
    integrations: [
      linkedErrorsIntegration(),
      onUncaughtExceptionIntegration(),
      onUnhandledRejectionIntegration(),
    ],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
  });

  return {
    captureError: (error, route) => {
      captureException(error, { tags: { route } });
    },
    close: async () => {
      await close(2000);
    },
  };
};
