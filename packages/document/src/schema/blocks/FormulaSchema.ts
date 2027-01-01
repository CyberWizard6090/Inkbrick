import { blockBackgroundSchema } from './blockBackground';
import { COLOR_NAMES, HEX_COLOR } from '../../utils/colors';
import * as z from '../zod';
import { BlockSchema } from '../BlockSchema';
import { MAX_FORMULA_LENGTH } from '../../utils/formula';

export const formulaPropsSchema = z.object({
  background: blockBackgroundSchema.optional(),
  color: z.union([z.enum(COLOR_NAMES), z.string().regex(HEX_COLOR)]).optional(),
  spaceBefore: z.spacing,
  box: z.blockBoxSchema.optional(),
  /** Код формулы на LaTeX; пустой — блок ещё без формулы (показывается редактор). */
  latex: z.string().max(MAX_FORMULA_LENGTH).default(''),
});

export type FormulaProps = z.output<typeof formulaPropsSchema>;

export const FormulaSchema: BlockSchema<typeof formulaPropsSchema> = {
  flavour: 'block:formula',
  version: 1,
  name: 'Formula',
  icon: 'sigma',
  inline: false,
  allowedParents: ['role:hub'],
  allowedChildren: [],
  commands: [],
  shortcuts: [],
  rendererHint: 'formula-block',
  propsSchema: formulaPropsSchema,
};
