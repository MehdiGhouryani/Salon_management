export interface ClipboardWriter {
  writeText(text: string): Promise<void>;
}

function getClipboardWriter(): ClipboardWriter | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return navigator.clipboard;
}

/**
 * Copies text only when the browser confirms the write.
 * Returns false when the Clipboard API is unavailable or rejects the request.
 */
export async function copyTextToClipboard(
  text: string,
  clipboard: ClipboardWriter | null | undefined = getClipboardWriter()
): Promise<boolean> {
  const value = text.trim();
  if (!value || typeof clipboard?.writeText !== 'function') return false;

  try {
    await clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
