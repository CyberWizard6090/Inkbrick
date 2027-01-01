import { object, number, string, enum as choices, type output } from 'zod';

const distance = number().int().min(0).max(80).optional();
export const blockBoxSchema = object({
  after: distance,
  left: distance,
  right: distance,
  paddingTop: distance,
  paddingRight: distance,
  paddingBottom: distance,
  paddingLeft: distance,
  radius: distance,
  thickness: number().int().min(0).max(12).optional(),
  line: choices(['solid', 'dashed', 'dotted']).optional(),
  color: string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  shadow: choices(['soft', 'medium', 'strong']).optional(),
});
export type BlockBox = output<typeof blockBoxSchema>;
const shadows = { soft: '0 2px 6px #0002', medium: '0 4px 12px #0003', strong: '0 8px 22px #0005' };
/** Only validated values may enter inline styles or exported HTML. */
export function blockBoxStyle(props: Readonly<Record<string, unknown>>, reservedTop = 0) {
  const before = props.spaceBefore;
  const top =
    typeof before === 'number' && before >= 0 && before <= 80 ? before + reservedTop : undefined;
  if (!props.box && top === undefined) return undefined;
  const parsed = blockBoxSchema.safeParse(props.box ?? {});
  if (!parsed.success) return undefined;
  const box = parsed.data;
  const px = (n: number | undefined) => (n === undefined ? undefined : n + 'px');
  // Scale horizontal spacing proportionally only when it would leave no room for content.
  const inset = (box.left ?? 0) + (box.right ?? 0);
  const total = inset + (box.paddingLeft ?? 0) + (box.paddingRight ?? 0);
  const room = 48 + 2 * (box.thickness ?? 0);
  const fit = (n: number | undefined) =>
    !n || total <= 16
      ? px(n)
      : 'min(' + n + 'px, max(0px, (100% - ' + room + 'px) * ' + n + ' / ' + total + '))';
  const outer = fit(inset);
  return {
    boxSizing: 'border-box' as const,
    marginTop: px(top),
    marginBottom: px(box.after),
    marginLeft: fit(box.left),
    marginRight: fit(box.right),
    maxWidth: inset ? 'max(0px, calc(100% - ' + outer + '))' : undefined,
    paddingTop: px(box.paddingTop),
    paddingRight: fit(box.paddingRight),
    paddingBottom: px(box.paddingBottom),
    paddingLeft: fit(box.paddingLeft),
    borderRadius: px(box.radius),
    border: box.thickness
      ? box.thickness + 'px ' + (box.line ?? 'solid') + ' ' + (box.color ?? '#818b9c')
      : undefined,
    boxShadow: box.shadow ? shadows[box.shadow] : undefined,
  };
}

export function boxDeclarations(props: Readonly<Record<string, unknown>>) {
  const css = Object.entries(blockBoxStyle(props) ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) + ':' + value);
  return css;
}
