export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '')
  const trimmed = str.replace(/\r?\n/g, ' ')
  const formulaSafe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed
  return `"${formulaSafe.replace(/"/g, '""')}"`
}
