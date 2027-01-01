import type { AnyCommand } from './Command';
import { InsertTextCommand } from './InsertTextCommand';
import { DeleteTextCommand } from './DeleteTextCommand';
import { DeleteBackwardCommand } from './DeleteBackwardCommand';
import { SplitBlockCommand } from './SplitBlockCommand';
import { MorphBlockCommand } from './MorphBlockCommand';
import { InsertParagraphCommand } from './InsertParagraphCommand';
import { DeleteBlockCommand } from './DeleteBlockCommand';
import { DeleteBlocksCommand } from './DeleteBlocksCommand';
import { ToggleHeadingCommand } from './ToggleHeadingCommand';
import { ReplaceTextCommand } from './ReplaceTextCommand';
import { ToggleFormatCommand } from './ToggleFormatCommand';
import { SetBlockPropsCommand } from './SetBlockPropsCommand';
import { InsertBlockCommand } from './InsertBlockCommand';
import { DeleteRangeCommand } from './DeleteRangeCommand';
import { ConvertBlockCommand } from './ConvertBlockCommand';
import { MoveBlockCommand } from './MoveBlockCommand';
import { PasteFragmentCommand } from './PasteFragmentCommand';
import { DuplicateBlockCommand } from './DuplicateBlockCommand';
import { ToggleFormatRangeCommand } from './ToggleFormatRangeCommand';
import { SetInlineAttributesCommand } from './SetInlineAttributesCommand';
import { IndentBlockCommand, OutdentBlockCommand } from './IndentCommands';
import { InsertFormulaCommand } from './InsertFormulaCommand';
import { SetLineHeightCommand } from './SetLineHeightCommand';
import { SetAlignCommand } from './SetAlignCommand';
import { DeleteForwardCommand } from './DeleteForwardCommand';
import {
  ConvertBlocksCommand,
  DuplicateBlocksCommand,
  MoveBlocksCommand,
  SetBlockBackgroundsCommand,
} from './BlockGroupCommands';

export type { AnyCommand, Command, CommandContext } from './Command';

export {
  InsertTextCommand,
  DeleteTextCommand,
  DeleteBackwardCommand,
  DeleteForwardCommand,
  SplitBlockCommand,
  MorphBlockCommand,
  InsertParagraphCommand,
  DeleteBlockCommand,
  DeleteBlocksCommand,
  ToggleHeadingCommand,
  ReplaceTextCommand,
  ToggleFormatCommand,
  SetBlockPropsCommand,
  InsertBlockCommand,
  DeleteRangeCommand,
  ConvertBlockCommand,
  MoveBlockCommand,
  PasteFragmentCommand,
  DuplicateBlockCommand,
  ToggleFormatRangeCommand,
  SetInlineAttributesCommand,
  IndentBlockCommand,
  OutdentBlockCommand,
  InsertFormulaCommand,
  SetAlignCommand,
  SetLineHeightCommand,
  DuplicateBlocksCommand,
  MoveBlocksCommand,
  ConvertBlocksCommand,
  SetBlockBackgroundsCommand,
};

export const builtinCommands: readonly AnyCommand[] = [
  InsertTextCommand,
  DeleteTextCommand,
  DeleteBackwardCommand,
  DeleteForwardCommand,
  SplitBlockCommand,
  MorphBlockCommand,
  InsertParagraphCommand,
  DeleteBlockCommand,
  DeleteBlocksCommand,
  ToggleHeadingCommand,
  ReplaceTextCommand,
  ToggleFormatCommand,
  SetBlockPropsCommand,
  InsertBlockCommand,
  DeleteRangeCommand,
  ConvertBlockCommand,
  MoveBlockCommand,
  PasteFragmentCommand,
  DuplicateBlockCommand,
  ToggleFormatRangeCommand,
  SetInlineAttributesCommand,
  IndentBlockCommand,
  OutdentBlockCommand,
  InsertFormulaCommand,
  SetAlignCommand,
  SetLineHeightCommand,
  DuplicateBlocksCommand,
  MoveBlocksCommand,
  ConvertBlocksCommand,
  SetBlockBackgroundsCommand,
];
