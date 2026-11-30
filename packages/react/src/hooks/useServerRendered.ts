import { useSyncExternalStore } from 'react';

const noSubscription = () => () => {};

/**
 * `true` при серверном рендере и в первом кадре гидратации, `false` в обычном клиентском рендере и после гидратации.
 * Нужен, чтобы клиент в первом кадре нарисовал то же, что сервер: React сверяет разметку, а расхождение выбрасывает
 * серверный HTML и рисует всё заново. После гидратации React сам перерисует компонент со значением `false`.
 */
export function useServerRendered(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => false,
    () => true,
  );
}
