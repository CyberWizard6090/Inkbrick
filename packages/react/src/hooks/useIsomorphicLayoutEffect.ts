import { useEffect, useLayoutEffect } from 'react';

/**
 * `useLayoutEffect` в браузере и `useEffect` на сервере: React 18 при серверном рендере предупреждает о
 * `useLayoutEffect` («does nothing on the server»), а эффекты на сервере и так не выполняются. Редактор может
 * рисоваться на сервере (SSR), поэтому везде в компонентах — этот хук.
 */
export const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;
