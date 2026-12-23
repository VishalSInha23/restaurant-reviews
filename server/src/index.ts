import { buildApp } from './app';
import { ConfigError, loadConfig, type Config } from './config';
import { checkPendingMigrations, PendingMigrationsError } from './db/pending-migrations';

function loadConfigOrExit(): Config {
  try {
    return loadConfig();
  } catch (error) {
    const message = error instanceof ConfigError ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
}

const config = loadConfigOrExit();
const app = buildApp(config);

// Shuts down once: close the server, but force-exit if it does not finish quickly. Later
// signals are ignored so a second Ctrl-C cannot restart the timer.
let shuttingDown = false;

function shutdown(): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  const timeout = setTimeout(() => {
    app.log.error({ event: 'shutdown.timeout' }, 'shutdown timed out');
    process.exit(1);
  }, 10_000);
  timeout.unref();

  void app.close().then(() => {
    clearTimeout(timeout);
    process.exit(0);
  });
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, shutdown);
}

process.on('unhandledRejection', (reason) => {
  app.log.fatal({ err: reason }, 'unhandled rejection');
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  app.log.fatal({ err: error }, 'uncaught exception');
  process.exit(1);
});

try {
  await checkPendingMigrations(app.db, config.nodeEnv === 'production', app.log);
} catch (error) {
  if (error instanceof PendingMigrationsError) {
    process.stderr.write(`${error.message}\n`);
  } else {
    app.log.fatal({ err: error }, 'failed to check migrations');
  }
  process.exit(1);
}

try {
  await app.listen({ port: config.port, host: config.host });
  if (config.appDistMissing !== null) {
    app.log.warn(
      `APP_DIST_DIR: no build in ${config.appDistMissing}, serving the API only (run npm run build)`,
    );
  } else if (config.appDistDir !== null) {
    app.log.info(`app served at ${config.appOrigin} (from ${config.appDistDir})`);
  } else {
    app.log.info('APP_DIST_DIR not set: API only (run the app with npm run dev:app)');
  }
} catch (error) {
  app.log.fatal({ err: error }, 'failed to start server');
  process.exit(1);
}
