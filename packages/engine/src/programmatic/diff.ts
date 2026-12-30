import type { BaseBlock, DocumentSnapshot } from '@inkbrick/document';
import { compareSnapshots } from '../versions/compare';

export type ChangeType =
  | 'BlockCreated'
  | 'BlockDeleted'
  | 'BlockMoved'
  | 'BlockConverted'
  | 'PropsChanged'
  | 'MetadataChanged'
  | 'TextChanged'
  | 'FormattingChanged'
  | 'ChildrenChanged';
export interface ChangeDescriptor {
  type: ChangeType;
  blockId: string;
  before?: BaseBlock;
  after?: BaseBlock;
}

const text = (b: BaseBlock) => b.content.map((node) => node.insert).join('');
const styles = (b: BaseBlock) =>
  b.content
    .filter((node) => node.attributes && Object.keys(node.attributes).length)
    .map((node) => node.attributes);
export class DocumentDiff {
  compareBlocks(before?: BaseBlock, after?: BaseBlock): ChangeDescriptor[] {
    const id = before?.id ?? after?.id;
    if (!id) return [];
    if (before && after && before.id !== after.id)
      return [...this.compareBlocks(before), ...this.compareBlocks(undefined, after)];
    const types: ChangeType[] = [];
    if (!before) types.push('BlockCreated');
    else if (!after) types.push('BlockDeleted');
    else {
      if (before.parentId !== after.parentId) types.push('BlockMoved');
      if (before.flavour !== after.flavour) types.push('BlockConverted');
      if (JSON.stringify(before.props) !== JSON.stringify(after.props)) types.push('PropsChanged');
      if (JSON.stringify(before.meta) !== JSON.stringify(after.meta)) types.push('MetadataChanged');
      const sameText = text(before) === text(after);
      if (!sameText) types.push('TextChanged');
      if (
        JSON.stringify(styles(before)) !== JSON.stringify(styles(after)) ||
        (sameText && JSON.stringify(before.content) !== JSON.stringify(after.content))
      )
        types.push('FormattingChanged');
      if (JSON.stringify(before.children) !== JSON.stringify(after.children))
        types.push('ChildrenChanged');
    }
    return structuredClone(types.map((type) => ({ type, blockId: id, before, after })));
  }
  compare(before: DocumentSnapshot, after: DocumentSnapshot) {
    // History deliberately ignores metadata, but a patch review must report it.
    const { added, removed, changed, reordered } = compareSnapshots(before, after);
    const ids = new Set([...added, ...removed, ...changed, ...reordered]);
    for (const [id, block] of Object.entries(after.blocks)) {
      if (JSON.stringify(before.blocks[id]?.meta) !== JSON.stringify(block.meta)) ids.add(id);
    }
    return this.compareAffected(
      [...ids],
      (id) => before.blocks[id],
      (id) => after.blocks[id],
    );
  }
  compareAffected(
    ids: readonly string[],
    before: (id: string) => BaseBlock | undefined,
    after: (id: string) => BaseBlock | undefined,
  ) {
    const changes: ChangeDescriptor[] = [];
    for (const id of ids) {
      const a = before(id),
        b = after(id);
      changes.push(...this.compareBlocks(a, b));
      if (!a || !b) continue;
      const old = a.children.filter((key) => after(key)?.parentId === id);
      const next = b.children.filter((key) => before(key)?.parentId === id);
      next.forEach((key, i) => {
        if (old[i] !== key)
          changes.push(
            structuredClone({
              type: 'BlockMoved',
              blockId: key,
              before: before(key),
              after: after(key),
            } as const),
          );
      });
    }
    return changes;
  }
}
