export function printDocument(title: string, content: string) {
  const escaped = content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const printWindow = window.open("", "_blank");
  if (printWindow) {
    printWindow.document.write(`
      <html><head><title>${title}</title>
      <style>body { font-family: Georgia, serif; padding: 40px; line-height: 1.6; white-space: pre-wrap; max-width: 800px; margin: 0 auto; } @media print { body { padding: 20px; } }</style>
      </head><body>${escaped}</body></html>
    `);
    printWindow.document.close();
    printWindow.print();
  }
}

export function downloadTextFile(content: string, fileName: string) {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function sanitizeFileName(name: string): string {
  return name.replace(/\s+/g, "_");
}
