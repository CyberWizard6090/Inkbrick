import * as z from '../zod';

import { blockBackgroundSchema } from './blockBackground';
import { BlockSchema } from '../BlockSchema';

export const quotePropsSchema = z.object({
  spaceBefore: z.spacing,
  box: z.blockBoxSchema.optional(),
  lineHeight: z.lineHeight,
  align: z.enum(['left', 'center', 'right', 'justify']).optional(),
  /** Цвет фона блока: имя из `BLOCK_BACKGROUNDS` или `#rrggbb`; без него фона нет. */
  background: blockBackgroundSchema.optional(),
});

export const QuoteSchema: BlockSchema<typeof quotePropsSchema> = {
  flavour: 'block:quote',
  version: 1,
  name: 'Quote',
  icon: 'quote',

  allowedParents: ['role:hub'],
  allowedChildren: [],
  enter: { exitWhenEmpty: true },

  commands: ['split-block'],
  shortcuts: [],
  rendererHint: 'quote-block',

  propsSchema: quotePropsSchema,
};
