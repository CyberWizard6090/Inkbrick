import { Icon, type IconName } from '../icons/Icon';
import type { TFunction } from '@inkbrick/locales';
import { en, type MessageKey } from '../i18n/en';
import type { SlashMenuItem } from './types';

const messageKey = (id: string, part: 'title' | 'description' | 'keywords') =>
  `slash.item.${id}.${part}` as MessageKey;

/** Строка приложения по ключу; `undefined`, если ключа нет в словаре (переводчик в этом случае возвращает сам ключ). */
const appText = (t: TFunction, key: string | undefined): string | undefined => {
  if (!key) return undefined;

  const value = t(key as MessageKey);

  return value === '' || value === key ? undefined : value;
};

/** Название, описание и слова поиска из словаря приложения по `titleKey`, `descriptionKey`, `keywordsKey`. */
function localizeByKeys(item: SlashMenuItem, t: TFunction): SlashMenuItem {
  if (!item.titleKey && !item.descriptionKey && !item.keywordsKey) return item;

  const keywords = appText(t, item.keywordsKey);

  return {
    ...item,
    title: appText(t, item.titleKey) ?? item.title,
    description: appText(t, item.descriptionKey) ?? item.description,
    keywords: keywords
      ? [...new Set([...(item.keywords ?? []), ...splitKeywords(keywords)])]
      : item.keywords,
  };
}

const splitKeywords = (value: string) =>
  value
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);

function item(
  id: string,
  icon: IconName,
  flavour = id,
  props?: SlashMenuItem['props'],
  group: SlashMenuItem['group'] = 'basic',
): SlashMenuItem {
  return {
    id,
    group,
    flavour: 'block:' + flavour,
    icon: <Icon name={icon} />,
    title: en[messageKey(id, 'title')],
    description: en[messageKey(id, 'description')],
    keywords: splitKeywords(en[messageKey(id, 'keywords')]),
    ...(props && { props }),
  };
}

export const defaultSlashItems: readonly SlashMenuItem[] = Object.freeze([
  item('text', 'text', 'paragraph'),
  ...([1, 2, 3, 4, 5, 6] as const).map((level) =>
    item(`heading-${level}`, `heading-${level}`, 'heading', { level }),
  ),
  item('bullet-list', 'list', 'list', { type: 'bullet' }),
  item('numbered-list', 'list-ordered', 'list', { type: 'ordered' }),
  item('todo-list', 'list-todo', 'list', { type: 'todo', checked: false }),
  item('quote', 'quote'),
  item('code', 'code', 'code', undefined, 'advanced'),
  item('callout', 'info'),
  item('image', 'image', 'image', undefined, 'media'),
  item('formula', 'sigma', 'formula', undefined, 'advanced'),
  item('divider', 'divider'),
]);

function translateItem(item: SlashMenuItem, t: TFunction): SlashMenuItem {
  return {
    ...item,
    title: t(messageKey(item.id, 'title')),
    description: t(messageKey(item.id, 'description')),
    // Английские слова остаются в поиске: «h1», «todo» и т. п. работают на любом языке.
    keywords: [
      ...new Set([...(item.keywords ?? []), ...splitKeywords(t(messageKey(item.id, 'keywords')))]),
    ],
  };
}
export function localizeSlashItems(t: TFunction): readonly SlashMenuItem[] {
  return defaultSlashItems.map((item) => translateItem(item, t));
}

/**
 * Итоговый список пунктов: `false` — меню выключено; массив — пункты приложения
 * дополняют стандартные (одинаковый id заменяет стандартный пункт).
 */
export function resolveSlashItems(
  custom: readonly SlashMenuItem[] | false | undefined,
  t?: TFunction,
): readonly SlashMenuItem[] {
  if (custom === false) return [];

  const defaults = t ? localizeSlashItems(t) : defaultSlashItems;

  if (!custom || custom.length === 0) return defaults;

  const overrides = new Map(custom.map((item) => [item.id, t ? localizeByKeys(item, t) : item]));
  const merged = defaults.map((item) => overrides.get(item.id) ?? item);
  const extra = custom
    .filter((item) => !defaultSlashItems.some((d) => d.id === item.id))
    .map((item) =>
      t && (item.titleKey || item.descriptionKey || item.keywordsKey)
        ? localizeByKeys(item, t)
        : t && messageKey(item.id, 'title') in en
          ? translateItem(item, t)
          : item,
    );

  return [...merged, ...extra];
}
