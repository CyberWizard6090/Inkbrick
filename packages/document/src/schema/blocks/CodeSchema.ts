import * as z from '../zod';
import { BlockSchema } from '../BlockSchema';

export const codePropsSchema = z.object({
  spaceBefore: z.spacing,
  box: z.blockBoxSchema.optional(),
  /** Язык для подсветки (подсветку обеспечивает приложение); 'plain' — без языка. */
  language: z.string().default('plain'),
  collapsed: z.boolean().optional(),
  caption: z.string().max(2000).optional(),
});

export type CodeProps = z.output<typeof codePropsSchema>;

export const CodeSchema: BlockSchema<typeof codePropsSchema> = {
  flavour: 'block:code',
  version: 1,
  name: 'Code',
  icon: 'code',

  allowedParents: ['role:hub'],
  allowedChildren: [],
  enter: { mode: 'newline' },
  // Цвет и выделение кода даёт подсветка синтаксиса: своё оформление её перекрывало бы.
  plainText: true,

  commands: [],
  shortcuts: [],
  rendererHint: 'code-block',

  propsSchema: codePropsSchema,
};
