import { ToggleSchema, blockBoxStyle } from '@inkbrick/document';
import { BlockChildren, Editable, defineBlock } from '@inkbrick/react';

// Existing documents keep their heading and children, always expanded.
export const legacySection = defineBlock({
  schema: ToggleSchema,
  component: ({ block }) => (
    <div
      data-block-id={block.id}
      data-inkbrick-block="legacy-section"
      className="block"
      style={blockBoxStyle(block.props)}
    >
      <Editable block={block} />
      <BlockChildren id={block.id} />
    </div>
  ),
});
