/** Содержимое буфера при вставке: прочитано сразу в событии (потом браузер его не отдаёт), обработано — когда угодно. */
export interface ClipboardSnapshot {
  readonly text: string;
  readonly html: string;
  /** Точный фрагмент Inkbrick (`FRAGMENT_MIME`), если копировали из Inkbrick. */
  readonly json: string;
  readonly files: readonly File[];
}
