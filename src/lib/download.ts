export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadText = (filename: string, text: string, type: string) => downloadBlob(filename, new Blob([text], { type }));

export const downloadJson = (filename: string, value: unknown) => downloadText(filename, JSON.stringify(value, null, 2), 'application/json');
