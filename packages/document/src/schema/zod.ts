/**
 * Функции zod, которыми описаны встроенные схемы. Импорт по именам, а не через пространство имён `z`: так сборщик берёт
 * только нужное, а не весь zod со всеми языками сообщений об ошибках (около 65 КБ gzip разницы в приложении).
 * Публичный `z` для своих блоков по-прежнему экспортируется из `@inkbrick/document`.
 */
export { object, string, number, boolean, array, literal, union, enum } from 'zod';
// `output` — то же, что `z.infer`: сборщик типов (rollup-plugin-dts) превращает `z.infer` в `infer<…>`, а это ключевое
// слово — опубликованный .d.ts не читался бы.
export type { output } from 'zod';

import { number } from 'zod';
export const spacing = number().min(0).max(80).optional();
export const lineHeight = number().min(1).max(3).optional();

export { blockBoxSchema } from '../utils/blockBox';
