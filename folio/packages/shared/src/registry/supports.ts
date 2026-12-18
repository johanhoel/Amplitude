// `supports` to attributes (PLAN 4.3, 4.4): a block's attribute schema gains the style attributes it supports.
import { z } from 'zod';
import { STYLE_ATTR_KEYS, styleAttrShapes, type Supports } from '../schema/style.js';

/** The style attribute names a `supports` object turns on. */
export function supportedStyleKeys(supports: Supports | undefined): (keyof Supports)[] {
  if (supports === undefined) return [];
  return STYLE_ATTR_KEYS.filter((k) => supports[k] === true);
}

/** The zod shape of the style attributes a block supports, each optional. */
export function supportsShape(supports: Supports | undefined): Partial<typeof styleAttrShapes> {
  const shape: Partial<typeof styleAttrShapes> = {};
  for (const k of supportedStyleKeys(supports)) Object.assign(shape, { [k]: styleAttrShapes[k] });
  return shape;
}

/**
 * Adds the supported style attributes to a block's own attribute object schema. The object's unknown-key rule and
 * its refinements stay (a strict schema stays strict, so a style attribute the block does not support fails like
 * any unknown key). Throws when one of the block's own attributes has the name of a style attribute it supports;
 * an own attribute named after an unsupported one is checked by checkBlockDef (4.3).
 */
export function withSupports(schema: z.ZodObject, supports: Supports | undefined): z.ZodObject {
  for (const k of supportedStyleKeys(supports)) {
    if (Object.hasOwn(schema.shape, k)) {
      throw new Error(`withSupports(): block attribute "${k}" clashes with the style attribute the block supports`);
    }
  }
  return schema.safeExtend(supportsShape(supports) as z.ZodRawShape);
}
