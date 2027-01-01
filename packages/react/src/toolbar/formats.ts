export const FORMATS = [
  { format: 'bold', shortcut: 'Mod-B' },
  { format: 'italic', shortcut: 'Mod-I' },
  { format: 'underline', shortcut: 'Mod-U' },
  { format: 'strike', shortcut: 'Mod-Shift-X' },
  { format: 'code', shortcut: 'Mod-E' },
] as const;

export const ALIGN_ICONS = {
  left: 'align-left',
  center: 'align-center',
  right: 'align-right',
  justify: 'align-justify',
} as const;
