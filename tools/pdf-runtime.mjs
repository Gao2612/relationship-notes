// 构建时生成注入 client.js 的运行时模块（build.mjs 与测试共用）。
/** 注入模块：PDF.js 按需加载器与两个 Worker 的源码字符串（测试也用它单独验证 PDF 加载）。 */
export function pdfRuntimeModule({ pdfLibrary, worker, analysisWorker }) {
  return `const PDF_LIBRARY_SOURCE=${JSON.stringify(pdfLibrary)};
let pdfLibrary=null;
async function evaluatePDFJS(){
  try{
    const url=URL.createObjectURL(new Blob([PDF_LIBRARY_SOURCE+'\\nexport default __RN_PDFJS__;'],{type:'text/javascript'}));
    try{return (await import(url)).default}finally{URL.revokeObjectURL(url)}
  }catch(moduleError){
    try{return new Function(PDF_LIBRARY_SOURCE+';return __RN_PDFJS__;')()}
    catch{throw new Error('宿主的安全设置不允许加载 PDF 解析组件，请改用文本格式的聊天导出。')}
  }
}
export const loadPDFJS=()=>pdfLibrary||(pdfLibrary=evaluatePDFJS().catch(error=>{pdfLibrary=null;throw error}));
export const PDF_WORKER_SOURCE=${JSON.stringify(worker)};
export const ANALYSIS_WORKER_SOURCE=${JSON.stringify(analysisWorker)};`;
}
