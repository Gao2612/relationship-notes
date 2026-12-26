// 宿主路由的公共部分：已知错误、JSON 请求体、统一响应、超时与取消、路由注册。
const PREFIX = '/api/relationship-notes/';

/** 可以原样告诉界面的错误；其他异常只返回各路由的通用提示。 */
export class HttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * 读取 POST JSON 请求体。
 * @param {{limit:number, tooLong?:string, tooLongStatus?:number, invalid?:string, allowEmpty?:boolean}} options
 */
export async function readJson(
  request,
  { limit, tooLong = '请求内容过长。', tooLongStatus = 400, invalid = '请求必须为 JSON。', allowEmpty = false }
) {
  if (request.method !== 'POST') throw new HttpError('仅支持 POST。', 405);
  const raw = await request.text();
  if (raw.length > limit) throw new HttpError(tooLong, tooLongStatus);
  if (allowEmpty && !raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(invalid);
  }
}

/** 把 work(request) 的返回值包成 {ok:true,…}；异常包成 {ok:false,error}。 */
export function jsonHandler({ fallback, fallbackStatus = 502 }, work) {
  return async request => {
    try {
      return Response.json({ ok: true, ...(await work(request)) });
    } catch (error) {
      const known = error instanceof HttpError;
      return Response.json(
        { ok: false, error: known ? error.message : fallback },
        { status: known ? error.status : fallbackStatus }
      );
    }
  };
}

/** 在时限内执行 work(signal)；超时与调用方取消都会中止 work，并给出明确错误。 */
export function bounded(parent, timeoutMs, work, { cancelled, timeout }) {
  const controller = new AbortController();
  let timer, abort;
  const stopped = new Promise((_, reject) => {
    const stop = error => {
      controller.abort();
      reject(error);
    };
    abort = () => stop(new HttpError(cancelled, 499));
    if (parent?.aborted) return abort();
    parent?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => stop(new HttpError(timeout, 504)), timeoutMs);
  });
  const task = Promise.resolve().then(() => {
    controller.signal.throwIfAborted();
    return work(controller.signal);
  });
  return Promise.race([stopped, task]).finally(() => {
    clearTimeout(timer);
    parent?.removeEventListener('abort', abort);
  });
}

export function registerRoute(scoped, path, fetch) {
  scoped.connection.fetch.register({ path: PREFIX + path, methods: ['POST'], requestBody: 'buffered', fetch });
}

export const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
