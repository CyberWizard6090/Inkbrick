import { virtualRenderer } from './virtualRenderer';

/** Рендерер для `renderer="virtual"`: отдельный чанк, его грузит `DocumentView`, только когда он выбран. */
export const defaultVirtualRenderer = virtualRenderer();
