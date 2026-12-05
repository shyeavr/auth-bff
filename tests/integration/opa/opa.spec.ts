import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { trace } from '@opentelemetry/api';
import { StatusCodes } from 'http-status-codes';
import { agent } from 'supertest';
import type { Application } from 'express';
import { getApp } from '@src/app';
import { SERVICES } from '@common/constants';
import { initConfig, getConfig } from '@common/config';

describe('opa', function () {
  let app: Application;

  beforeAll(async function () {
    await initConfig(true);
    [app] = await getApp({
      override: [
        { token: SERVICES.LOGGER, provider: { useValue: await jsLogger({ enabled: false }) } },
        { token: SERVICES.TRACER, provider: { useValue: trace.getTracer('testTracer') } },
      ],
      useChild: true,
    });
  });

  afterEach(function () {
    vi.restoreAllMocks();
  });

  describe('#EvaluateOpa', function () {
    describe('Happy Path', function () {
      it('should forward the request to the upstream under /v1/data', async function () {
        let receivedMethod: string | undefined;
        let receivedUrl: string | undefined;
        const upstream = createServer((req, res) => {
          receivedMethod = req.method;
          receivedUrl = req.url;
          res.writeHead(StatusCodes.OK, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ result: true }));
        });
        await new Promise<void>((resolve) => upstream.listen(0, resolve));
        const { port } = upstream.address() as AddressInfo;

        const config = getConfig();
        const originalGet = config.get.bind(config);
        vi.spyOn(config, 'get').mockImplementation((key: string) =>
          key === 'opa.servers' ? { ...originalGet(key), prod: `http://127.0.0.1:${port}` } : originalGet(key as never)
        );

        try {
          const response = await agent(app)
            .post('/opa/prod/evaluate/authz/allow')
            .send({ input: { user: 'alice' } });

          expect(response.status).toBe(StatusCodes.OK);
          expect(response.body).toEqual({ result: true });
          expect(receivedMethod).toBe('POST');
          expect(receivedUrl).toBe('/v1/data/authz/allow');
        } finally {
          vi.restoreAllMocks();
          await new Promise<void>((resolve) => upstream.close(() => resolve()));
        }
      });
    });

    describe('Bad Path', function () {
      it('should return 503 when opa.enabled is false', async function () {
        const config = getConfig();
        const originalGet = config.get.bind(config);
        vi.spyOn(config, 'get').mockImplementation((key: string) => (key === 'opa.enabled' ? false : originalGet(key as never)));

        let disabledApp: Application;
        try {
          [disabledApp] = await getApp({
            override: [
              { token: SERVICES.LOGGER, provider: { useValue: await jsLogger({ enabled: false }) } },
              { token: SERVICES.TRACER, provider: { useValue: trace.getTracer('testTracer') } },
            ],
            useChild: true,
          });
        } finally {
          vi.restoreAllMocks();
        }

        const response = await agent(disabledApp).post('/opa/prod/evaluate/authz/allow');

        expect(response.status).toBe(StatusCodes.SERVICE_UNAVAILABLE);
        expect(response.body).toMatchObject({ message: 'OPA capabilities are disabled on this node' });
      });

      it('should return 405 for a DELETE request', async function () {
        const response = await agent(app).delete('/opa/prod/evaluate/authz/allow');

        expect(response.status).toBe(StatusCodes.METHOD_NOT_ALLOWED);
        expect(response.body).toHaveProperty('message');
      });

      it('should return 405 for a PUT request', async function () {
        const response = await agent(app).put('/opa/prod/evaluate/authz/allow');

        expect(response.status).toBe(StatusCodes.METHOD_NOT_ALLOWED);
        expect(response.body).toHaveProperty('message');
      });

      it('should return 400 when no document path is given', async function () {
        const response = await agent(app).get('/opa/prod/evaluate/');

        expect(response.status).toBe(StatusCodes.BAD_REQUEST);
        expect(response.body).toMatchObject({ message: 'Missing OPA document path' });
      });

      it('should return 404 for an unknown environment', async function () {
        const response = await agent(app).post('/opa/nonexistent/evaluate/authz/allow');

        expect(response.status).toBe(StatusCodes.NOT_FOUND);
        expect(response.body).toMatchObject({ message: `OPA environment 'nonexistent' not found` });
      });

      it.each(['toString', 'constructor', '__proto__'])(
        'should return 404 for the inherited object key %s as environment',
        async function (environment) {
          const response = await agent(app).get(`/opa/${environment}/evaluate/x`);

          expect(response.status).toBe(StatusCodes.NOT_FOUND);
          expect(response.body).toMatchObject({ message: `OPA environment '${environment}' not found` });
        }
      );

      it.each(['/opa', '/opa/', '/opa/prod'])('should return a JSON 404 for the unmatched path %s', async function (path) {
        const response = await agent(app).get(path);

        expect(response.status).toBe(StatusCodes.NOT_FOUND);
        expect(response.headers['content-type']).toMatch(/application\/json/);
        expect(response.body).toEqual({ message: 'not found' });
      });
    });

    describe('Sad Path', function () {
      it('should return 502 when opa is enabled but the upstream is unreachable', async function () {
        const response = await agent(app)
          .post('/opa/prod/evaluate/authz/allow')
          .send({ input: { user: 'alice' } });

        expect(response.status).toBe(StatusCodes.BAD_GATEWAY);
        expect(response.body).toMatchObject({ message: 'OPA server is unreachable', environment: 'prod' });
        expect(response.body).toHaveProperty('targetUrl');
      });
    });
  });
});
