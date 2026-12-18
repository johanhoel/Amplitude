// @folio/shared/fields (PLAN 9.5): FieldSchema types, the FieldDef alias, fieldsToZod, defaultsOf, zodIssueMessage
// and field value helpers.
export { FIELD_LIMITS, FIELD_TYPES, OPTION_SOURCES, TEXT_FORMATS } from './types.js';
export type {
  FieldBase,
  FieldDef,
  FieldSchema,
  FieldType,
  Option,
  OptionSource,
  ShowIf,
  TextFormat,
  UploadedFile,
} from './types.js';
export { EMAIL_RE, PHONE_RE, fieldToZod, fieldsToZod } from './zod.js';
export type { FieldsToZodOptions } from './zod.js';
export {
  defaultsOf,
  emptyValueOf,
  fieldEntries,
  isEmptyValue,
  isFieldShown,
  isLiteralLabel,
  labelText,
} from './values.js';
export type { FieldsInput } from './values.js';
export { VALIDATION_CODES, issueCode, zodIssueMessage } from './messages.js';
export type { ValidationCode } from './messages.js';
