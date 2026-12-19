// HttpError, ValidationError, definePlugin and the testing kit stubs.
import { describe, expect, it } from 'vitest';
import { HttpError, ValidationError, definePlugin, type PluginApi } from '@folio/plugin-api';
import { createTestApi, createTestApp } from '@folio/plugin-api/testing';

describe('HttpError', () => {
  it('carries status, code, message key and vars', () => {
    const e = new HttpError(409, 'no_key', 'errors.no_key', { count: 2 });
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(HttpError);
    expect(e.name).toBe('HttpError');
    expect([e.status, e.code, e.messageKey, e.message]).toEqual([409, 'no_key', 'errors.no_key', 'errors.no_key']);
    expect(e.vars).toEqual({ count: 2 });
  });

  it('without a message leaves the text to core and logs the code', () => {
    const e = new HttpError(404, 'not_found');
    expect(e.messageKey).toBeUndefined();
    expect(e.message).toBe('not_found');
    expect(e.vars).toEqual({});
  });

  it('refuses a status that is not an error status', () => {
    for (const status of [200, 302, 600, 404.5, Number.NaN]) {
      expect(() => new HttpError(status, 'x')).toThrow(RangeError);
    }
  });
});

describe('ValidationError', () => {
  it('is a 422 validation_failed with a path', () => {
    const e = new ValidationError('errors.duplicate_key', 'fields.2.key', { key: 'email' });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('ValidationError');
    expect([e.status, e.code, e.message, e.path]).toEqual([422, 'validation_failed', 'errors.duplicate_key', 'fields.2.key']);
    expect(e.vars).toEqual({ key: 'email' });
    expect(new ValidationError('=Literal text').path).toBeUndefined();
  });
});

describe('definePlugin', () => {
  it('returns the module it was given', async () => {
    const seen: string[] = [];
    const plugin = { activate: async (api: PluginApi) => void seen.push(api.id) };
    const { activate, deactivate } = definePlugin(plugin);
    expect(activate).toBe(plugin.activate);
    expect(deactivate).toBeUndefined();
    await activate({ id: 'demo' } as PluginApi);
    expect(seen).toEqual(['demo']);
  });
});

describe('@folio/plugin-api/testing before P3', () => {
  it('says which phase builds the kit', async () => {
    await expect(createTestApi({ id: 'forms' })).rejects.toThrow('not implemented until P3');
    await expect(createTestApp({ plugins: ['forms'] })).rejects.toThrow('not implemented until P3');
  });
});
