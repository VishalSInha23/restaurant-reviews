import { mkdirSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet, { type FastifyHelmetOptions } from '@fastify/helmet';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { API_PREFIX, IMAGE } from '@restaurants/core';
import type { Config } from './config';
import { createDb, type Db } from './db/client';
import { buildLoggerOptions, createGenReqId } from './logger';
import { AppLogController, captureResponseBody } from './log-controller';
import { enterRequestContext } from './request-context';
import { createKeyStore, type KeyStore } from './security/keystore';
import { createPasswordService, type PasswordService } from './security/passwords';
import { createSessionService, type SessionService } from './security/sessions';
import { createImageService, type ImageService } from './storage/images';
import { createStorage, type Storage } from './storage/storage';
import { createCountryStateCityDirectory } from './location/country-state-city-directory';
import type { LocationDirectory } from './location/location-directory';
import errorHandler from './plugins/error-handler';
import apiHeaders from './plugins/api-headers';
import csrf from './plugins/csrf';
import authenticate from './plugins/authenticate';
import spa from './plugins/spa';
import { api } from './api';

// Static image files are content-addressed (UUID keys), so they can be cached forever.
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

// The security services the HTTP layer uses. Tests inject their own instances (e.g. a
// keystore with a different active key) while production builds them from config.
export interface AppSecurity {
  keyStore: KeyStore;
  passwords: PasswordService;
  sessions: SessionService;
}

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    db: Db;
    security: AppSecurity;
    storage: Storage;
    images: ImageService;
    // The offline countries/states/cities dataset behind the location picker.
    locations: LocationDirectory;
  }
}

// The app type later batches use when adding routes and tests.
export type App = FastifyInstance;

export interface BuildAppDeps {
  // Inject a database (tests share one); when omitted the app owns its pool.
  db?: Db;
  // Injectable security services; each falls back to a config-backed instance.
  keyStore?: KeyStore;
  passwords?: PasswordService;
  sessions?: SessionService;
  // Injectable storage (tests use a temp dir); otherwise built from config.
  storage?: Storage;
  // Injectable location directory (tests use a stub); otherwise the bundled dataset.
  locations?: LocationDirectory;
}

const PURGE_INTERVAL_MS = 60 * 60 * 1000;

// Helmet defaults; add an external image origin when images are not served from the app origin.
function helmetOptions(storage: Storage): FastifyHelmetOptions {
  const origin = storage.publicOrigin;
  if (origin === null) {
    return {};
  }
  return {
    contentSecurityPolicy: {
      directives: {
        imgSrc: ["'self'", 'data:', origin],
      },
    },
  };
}

// Builds the Fastify instance. Does not call `ready()` or `listen()` so tests can add
// routes before starting.
export function buildApp(config: Config, deps: BuildAppDeps = {}): FastifyInstance {
  const logController = new AppLogController({ requestIdLogLabel: 'requestId' });
  const app = Fastify({
    logger: buildLoggerOptions(config),
    genReqId: createGenReqId(config.log.requestIdFormat),
    logController,
    trustProxy: config.trustProxy,
    bodyLimit: 100 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('config', config);

  // Makes the current request available to code that has no request argument (db, storage).
  app.addHook('onRequest', enterRequestContext);

  // Debug-only request/response bodies; both are no-ops unless the log level is debug.
  app.addHook('preHandler', async (request) => {
    logController.requestBody(request);
  });
  app.addHook('onSend', captureResponseBody);

  // Only pools created here are closed on shutdown; an injected db is the caller's.
  if (deps.db !== undefined) {
    app.decorate('db', deps.db);
  } else {
    const { db, pool } = createDb(config.databaseUrl, app.log);
    app.decorate('db', db);
    app.addHook('onClose', async () => {
      await pool.end();
    });
  }

  const keyStore = deps.keyStore ?? createKeyStore(config);
  const passwords = deps.passwords ?? createPasswordService(keyStore, app.log);
  const sessions = deps.sessions ?? createSessionService({ db: app.db, config });
  app.decorate('security', { keyStore, passwords, sessions });

  const storage = deps.storage ?? createStorage(config, { log: app.log });
  app.decorate('storage', storage);
  app.decorate('images', createImageService(storage, app.log));

  // The countries/states/cities list is static and bundled, so the default directory is
  // simply constructed here; tests inject a stub to avoid loading the real dataset.
  app.decorate('locations', deps.locations ?? createCountryStateCityDirectory());

  // Purge expired sessions once at startup, then hourly. The timer is unref'ed so it never
  // keeps the process alive, and cleared on close. A purge failure is logged, not fatal.
  const purge = async (): Promise<void> => {
    try {
      const removed = await sessions.purgeExpired();
      app.log.debug({ event: 'session.purge', removed }, 'purged expired sessions');
    } catch (error) {
      app.log.error({ err: error }, 'failed to purge expired sessions');
    }
  };

  let purgeTimer: NodeJS.Timeout | undefined;
  app.addHook('onReady', async () => {
    await purge();
    purgeTimer = setInterval(() => {
      void purge();
    }, PURGE_INTERVAL_MS);
    purgeTimer.unref();
  });
  app.addHook('onClose', async () => {
    if (purgeTimer !== undefined) {
      clearInterval(purgeTimer);
      purgeTimer = undefined;
    }
  });

  app.register(helmet, helmetOptions(storage));
  app.register(errorHandler);
  app.register(apiHeaders);
  app.register(csrf);
  // Cookie parsing must be available before the auth plugin reads `request.cookies`.
  app.register(cookie);
  app.register(multipart, {
    limits: {
      fileSize: IMAGE.maxBytes,
      files: 1,
      fields: 10,
      fieldSize: 10 * 1024,
      parts: 11,
    },
  });
  // The local driver serves its upload directory; external storage serves images from its own origin.
  if (config.storage.driver === 'local') {
    mkdirSync(config.storage.uploadDir, { recursive: true });
    app.register(fastifyStatic, {
      root: config.storage.uploadDir,
      prefix: '/uploads/',
      decorateReply: false,
      index: false,
      dotfiles: 'deny',
      setHeaders: (res) => {
        res.header('Cache-Control', IMMUTABLE_CACHE_CONTROL);
      },
    });
  }
  app.register(authenticate);
  app.register(api, { prefix: API_PREFIX });
  // Serve the built SPA last: the API routes above still win because the static plugin only
  // claims files that exist, and only production (APP_DIST_DIR set) serves an app at all.
  if (config.appDistDir !== null) {
    app.register(spa, { appDistDir: config.appDistDir });
  }

  return app;
}
