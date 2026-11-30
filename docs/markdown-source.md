# Режим исходного Markdown

Документ можно показать и править как текст Markdown, а потом вернуться к блокам: правки переносятся в документ одной
правкой, которую отменяет `Ctrl+Z`.

## Подключение

```tsx
import { DocumentView, MarkdownSourceView, useMarkdownSource } from '@inkbrick/react';

function Editor() {
  const source = useMarkdownSource();

  return (
    <>
      <button onClick={() => void (source.active ? source.close() : source.open())}>
        {source.active ? 'Блоки' : 'Markdown'}
      </button>
      {source.active ? (
        <MarkdownSourceView value={source.text} onChange={source.setText} autoFocus />
      ) : (
        <DocumentView />
      )}
    </>
  );
}
```

Хук и поле работают внутри `<EditorProvider>`. Разбор и слияние — отдельный чанк, он грузится при первом `open()`;
подсветка разметки — тот же ленивый подсветчик, что у блока кода.

`useMarkdownSource()` возвращает:

| Поле             | Что это                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `active`         | режим включён                                                                             |
| `text`/`setText` | текст Markdown (пока режим включён)                                                       |
| `dirty`          | текст меняли после открытия                                                               |
| `open()`         | включить режим: текст документа (`toMarkdown`, первая строка `# …` — заголовок страницы)  |
| `close()`        | перенести правки в документ и выключить режим; `false` — не получилось, режим остаётся    |
| `cancel()`       | выключить режим без изменений документа                                                   |
| `error`          | почему `close()` вернул `false`: `'too-large'` (больше пределов разбора) или `'rejected'` |

Без правок `close()` документ не трогает и в историю ничего не пишет. В режиме только для чтения поле можно сделать
`readOnly`, а `close()` просто выключает режим.

`MarkdownSourceView` — обычный `<textarea>` поверх слоя подсветки: своя отмена, ввод с телефона и программы чтения с
экрана работают как в любом поле. Подпись по умолчанию — `markdownSource.label` из словаря, свою задаёт `label`. Стили —
`[data-inkbrick-ui='markdown-source']` с частями `highlight` и `input` (`packages/styles/src/ui/markdown-source.css`).

## Что сохраняется

Markdown выражает не всё: цвета, фон блока, оглавление, колонки, свои блоки в нём теряются. Поэтому текст не
разбирается целиком. Строки нового текста сравниваются со старыми, и:

- блок, строки которого не трогали, остаётся как был — со своим кодом, цветами, потомками, даже если в Markdown у него
  нет аналога (оглавление, блок в колонке);
- изменённые куски разбираются заново (`fromMarkdown`) и встают на место старых блоков, в того же родителя (в колонке —
  в ту же колонку);
- блок изменённого куска сохраняет код, если на его месте остался блок того же типа; то, чего в тексте не меняли
  (фон абзаца, цвет текста, свойства), берётся из старого блока. Правка одного слова не стирает цвет абзаца, а правка
  `## раздел` → `# раздел` меняет только уровень;
- сноски сохраняют свои коды: `[^1]` в тексте — это номер, при возврате он снова указывает на ту же сноску.

Что теряется: форматирование внутри изменённого куска, которого нет в Markdown (цвет части текста в правленом
абзаце), и вложенность блоков, которую Markdown выводит соседями (абзац с потомками).

## Без React

Слияние — функция `@inkbrick/document/markdown`, команда — в движке:

```ts
import { toMarkdown } from '@inkbrick/document';
import { mergeMarkdown } from '@inkbrick/document/markdown';
import { ReplaceDocumentCommand } from '@inkbrick/engine';

const text = toMarkdown(editor.document, { schema: editor.schema });
// …пользователь правит text…
const document = mergeMarkdown(editor.document, edited, { schema: editor.schema });

editor.dispatcher.register(ReplaceDocumentCommand);
editor.dispatch({ type: 'replaceDocument', payload: { document } });
```

`mergeMarkdown` возвращает тот же документ, если текст не менялся, и новый — иначе (исходный не меняется). Пределы —
как у `fromMarkdown` (`maxLength`, `maxBlocks`, `RangeError`). `replaceDocument` меняет только отличающиеся блоки и
проверяет только корень: документ должен быть собран из проверенных данных. Снимок из хранилища восстанавливает
`restoreDocument` (`@inkbrick/engine/versions`), он проверяет снимок схемой.

## Пример

Песочница: переключатель «Блоки / Markdown» в верхней панели (`apps/sandbox/src/components/SourceMode.tsx`).
