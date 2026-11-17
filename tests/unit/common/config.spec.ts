import { describe, it, expect } from 'vitest';
import { Ajv } from 'ajv';
import * as schemas from '@map-colonies/schemas';
import { getConfig, bffSchema } from '@common/config';
import defaultConfig from '../../../config/default.json';

const validBase = defaultConfig;

const validate = (overrides: Record<string, unknown>): { valid: boolean; errors: string } => {
  const ajv = new Ajv({ strict: false, allErrors: true });
  // the boilerplate schema $refs other shared schemas by $id
  for (const candidate of Object.values(schemas)) {
    if (typeof candidate === 'object' && '$id' in candidate) {
      ajv.addSchema(candidate as object);
    }
  }
  const fn = ajv.compile(bffSchema);
  const valid = fn({ ...validBase, ...overrides });
  return { valid, errors: ajv.errorsText(fn.errors) };
};

describe('config', () => {
  describe('#getConfig', () => {
    describe('#SadPath', () => {
      it('should throw when called before initConfig', function () {
        expect(() => getConfig()).toThrow('config not initialized');
      });
    });
  });

  describe('#bffSchema', () => {
    describe('#HappyPath', () => {
      it('should accept disabled manager and opa without url and servers', function () {
        expect(validate({ manager: { enabled: false }, opa: { enabled: false } }).valid).toBe(true);
      });

      it('should accept enabled manager and opa with url and servers', function () {
        const result = validate({ manager: { enabled: true, url: 'http://m' }, opa: { enabled: true, servers: { prod: 'http://o' } } });

        expect(result.valid).toBe(true);
      });
    });

    describe('#SadPath', () => {
      it('should reject enabled manager without url', function () {
        const result = validate({ manager: { enabled: true }, opa: { enabled: false } });

        expect(result.valid).toBe(false);
        expect(result.errors).toContain('url');
      });

      it('should reject enabled opa without servers', function () {
        const result = validate({ manager: { enabled: false }, opa: { enabled: true } });

        expect(result.valid).toBe(false);
        expect(result.errors).toContain('servers');
      });
    });
  });
});
