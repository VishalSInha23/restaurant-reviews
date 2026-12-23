import fp from 'fastify-plugin';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { ERROR_CODES, type ErrorBody, type ErrorCode } from '@restaurants/core';
import { AppError } from '../lib/errors';

// Zod issue `instancePath` (`/nested/a`) -> field key (`nested.a`), first message wins.
function validationFields(error: FastifyError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.validation ?? []) {
    const key = (issue.instancePath ?? '').replace(/^\//, '').replace(/\//g, '.');
    if (fields[key] === undefined) {
      fields[key] = issue.message ?? 'Invalid value';
    }
  }
  return fields;
}

function codeForStatus(status: number): ErrorCode {
  if (status === 401) {
    return ERROR_CODES.UNAUTHENTICATED;
  }
  if (status === 403) {
    return ERROR_CODES.FORBIDDEN;
  }
  if (status === 404) {
    return ERROR_CODES.NOT_FOUND;
  }
  if (status === 413) {
    return ERROR_CODES.PAYLOAD_TOO_LARGE;
  }
  return ERROR_CODES.VALIDATION_ERROR;
}

function sendInternalError(request: FastifyRequest, reply: FastifyReply, error: unknown): void {
  request.log.error({ err: error }, 'request failed');
  reply.status(500).send({
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'Something went wrong',
      requestId: request.id,
    },
  } satisfies ErrorBody);
}

async function errorHandler(app: FastifyInstance): Promise<void> {
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      if (error.validationContext === 'params') {
        reply.status(404).send({
          error: { code: ERROR_CODES.NOT_FOUND, message: 'Not found' },
        } satisfies ErrorBody);
        return;
      }
      const fields = validationFields(error);
      reply.status(400).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid input',
          ...(Object.keys(fields).length > 0 ? { fields } : {}),
        },
      } satisfies ErrorBody);
      return;
    }

    if (error instanceof AppError) {
      reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
        },
      } satisfies ErrorBody);
      return;
    }

    if (error.code === 'FST_ERR_CTP_INVALID_JSON_BODY') {
      reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Malformed JSON body' },
      } satisfies ErrorBody);
      return;
    }
    if (error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Unsupported content type' },
      } satisfies ErrorBody);
      return;
    }
    if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      reply.status(413).send({
        error: { code: ERROR_CODES.PAYLOAD_TOO_LARGE, message: 'Payload too large' },
      } satisfies ErrorBody);
      return;
    }

    if (isResponseSerializationError(error)) {
      sendInternalError(request, reply, error);
      return;
    }

    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      reply.status(status).send({
        error: { code: codeForStatus(status), message: error.message },
      } satisfies ErrorBody);
      return;
    }

    sendInternalError(request, reply, error);
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({
      error: { code: ERROR_CODES.NOT_FOUND, message: 'Not found' },
    } satisfies ErrorBody);
  });
}

export default fp(errorHandler, { name: 'error-handler' });
