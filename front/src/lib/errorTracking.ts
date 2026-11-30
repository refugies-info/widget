let capture: Promise<(error: unknown) => void> | undefined;

/** Sentry is only downloaded by the builds that have a DSN. */
export const startErrorTracking = () => {
  const { VITE_SENTRY_DSN, VITE_SENTRY_ENVIRONMENT, VITE_SENTRY_RELEASE } = import.meta.env;
  if (!VITE_SENTRY_DSN) return;

  capture = import("./sentry.js").then(({ startSentry }) =>
    startSentry(VITE_SENTRY_DSN, VITE_SENTRY_ENVIRONMENT, VITE_SENTRY_RELEASE),
  );
};

export const reportError = (error: unknown) => {
  // A blocked or failed download of Sentry must not break the widget
  capture?.then((captureError) => captureError(error)).catch(() => {});
};
