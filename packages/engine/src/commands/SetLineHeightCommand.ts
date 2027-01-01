import type { Command, CommandContext } from './Command';
import type { SetLineHeightPayload } from '../dispatcher/Intents';
import { orderRange } from '../utils';

function targets({ engine, transaction }: CommandContext, { from, to }: SetLineHeightPayload) {
  return (
    orderRange(
      transaction.getBlock.bind(transaction),
      engine.store.document.rootId,
      from,
      to,
    )?.blocks.filter((block) =>
      ['block:paragraph', 'block:heading', 'block:quote', 'block:list'].includes(block.flavour),
    ) ?? []
  );
}
export const SetLineHeightCommand: Command<SetLineHeightPayload, void> = {
  type: 'setLineHeight',
  canExecute(context, payload) {
    const n = payload.lineHeight;
    return (
      (n === null || (Number.isFinite(n) && n >= 1 && n <= 3)) &&
      targets(context, payload).length > 0
    );
  },
  execute(context, payload) {
    for (const block of targets(context, payload))
      context.engine.block.update(context.transaction, block.id, (current) => {
        const props = { ...current.props };
        if (payload.lineHeight === null) delete props.lineHeight;
        else props.lineHeight = payload.lineHeight;
        return { ...current, props };
      });
  },
};
