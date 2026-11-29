/**
 * `@inkbrick/engine/versions`: история версий документа — сохранение вручную и автоснимки, сравнение версий по блокам и
 * восстановление одной правкой (команда `restoreDocument`). Отдельный вход: приложению без истории версий он не добавляет
 * веса.
 */
export { VersionHistory, memoryVersionStorage } from './versions/history';
export type {
  AutoSaveOptions,
  VersionHistoryOptions,
  VersionInfo,
  VersionStorage,
} from './versions/history';
export { compareSnapshots } from './versions/compare';
export { RestoreDocumentCommand } from './commands/RestoreDocumentCommand';
export type { SnapshotDiff } from './versions/compare';
