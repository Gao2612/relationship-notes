// 从 PDF 聊天导出中按坐标还原文本行。PDF.js 由构建注入（见 tools/pdf-runtime.mjs），第一次导入 PDF 时才执行。
const MAX_PDF_BYTES = 256 * 1024 * 1024;

/** 同一行的文字片段坐标略有偏差：按行高的三分之一归并，再从左到右拼接，间隔较大处补空格。 */
export function pageLines(items) {
  const rows = [];
  for (const item of items) {
    if (!item.str?.trim()) continue;
    const x = Number(item.transform?.[4]) || 0,
      y = Number(item.transform?.[5]) || 0,
      height = Number(item.height) || 10;
    let row = rows.find(value => Math.abs(value.y - y) <= Math.max(2, height * 0.32));
    if (!row) rows.push((row = { y, items: [] }));
    row.items.push({ x, str: item.str });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map(row => {
      let text = '',
        right = null;
      for (const item of row.items.sort((a, b) => a.x - b.x)) {
        const gap = right !== null && item.x - right > 7;
        if (gap && !/\s$/.test(text) && !/^[，。！？；：、）】」』]/.test(item.str)) text += ' ';
        text += item.str;
        right = item.x + Math.max(1, item.str.length * 5);
      }
      return text.trim();
    })
    .filter(Boolean);
}

/** loadPdf 返回 PDF.js；workerSource 是它的 Worker 源码。dispose 释放 Worker 的 Blob URL。 */
export function createPdfReader({ loadPdf, workerSource }) {
  let workerUrl = '';
  const readLines = async file => {
    if (!loadPdf) throw new Error('PDF 解析组件未加载，请重新构建关系手记。');
    if (file.size > MAX_PDF_BYTES) throw new Error('PDF 超过 256 MiB，无法在本机读取。');
    const pdfjs = await loadPdf();
    if (!workerUrl) {
      workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    }
    const task = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      isEvalSupported: false,
      useWasm: false
    });
    try {
      const pdf = await task.promise,
        lines = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        lines.push(...pageLines((await page.getTextContent()).items));
        page.cleanup();
      }
      return lines;
    } finally {
      await task.destroy();
    }
  };
  return {
    readLines,
    dispose() {
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      workerUrl = '';
    }
  };
}
