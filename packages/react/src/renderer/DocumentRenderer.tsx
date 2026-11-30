import { createContext, type ComponentType } from 'react';

import type { BlockId } from '@inkbrick/document';

import { BlockRenderer } from './BlockRenderer';

export interface ChildListProps {
  readonly parentId: BlockId;
  readonly ids: readonly BlockId[];
}

/**
 * Способ отрисовки документа: как выводить детей каждого контейнера (страницы, заметки, вложенного списка).
 * Модель и команды от него не зависят. Встроенные варианты — `fullRenderer` (всё дерево, по умолчанию)
 * и `virtualRenderer()` (только блоки около видимой области).
 */
export interface DocumentRenderer {
  readonly ChildList: ComponentType<ChildListProps>;
}

function FullChildList({ ids }: ChildListProps) {
  return (
    <>
      {ids.map((id) => (
        <BlockRenderer key={id} id={id} />
      ))}
    </>
  );
}

export const fullRenderer: DocumentRenderer = { ChildList: FullChildList };

/** Сколько блоков каждого списка рисует `headRenderer`. */
const HEAD_BLOCKS = 50;

function HeadChildList({ ids }: ChildListProps) {
  return (
    <>
      {ids.slice(0, HEAD_BLOCKS).map((id) => (
        <BlockRenderer key={id} id={id} />
      ))}
    </>
  );
}

/**
 * Начало документа, пока не пришёл чанк виртуального рендерера (`renderer="virtual"`): первые блоки каждого списка.
 * Так рисуются и серверный рендер (SSR) — там чанка нет вовсе, и первый кадр клиента, который с серверным должен
 * совпасть при гидратации. Полное дерево большого документа здесь не годится, пустой документ — тоже.
 */
export const headRenderer: DocumentRenderer = { ChildList: HeadChildList };

export const DocumentRendererContext = createContext<DocumentRenderer>(fullRenderer);
