import { expect } from '@playwright/test';
import Ajv, { type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { schemas, type SchemaName } from '../test-data/schemas';

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const compiled = new Map<SchemaName, ValidateFunction>();

export function schemaErrors(name: SchemaName, value: unknown): string[] {
  let validate = compiled.get(name);
  if (!validate) {
    validate = ajv.compile(schemas[name]);
    compiled.set(name, validate);
  }
  if (validate(value)) return [];
  return (validate.errors ?? []).map((e) => `${e.instancePath || '(root)'} ${e.message}`);
}

export function expectSchema(value: unknown, name: SchemaName, context: string): void {
  expect(schemaErrors(name, value), `${context} should match the ${name} schema`).toEqual([]);
}
