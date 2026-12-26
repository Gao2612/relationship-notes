// 控制器与页面测试用的应用上下文：真实的状态、控制器与分析逻辑，只替换宿主接口和本机数据库。
import React from 'react';
import { createApp } from '../../src/app.js';
import * as engine from '../../src/engine.js';
import * as VIEW_FACTORIES from '../../src/views/index.js';

export const message = (sender, text, timestamp, extra) => ({ sender, text, timestamp, ...extra });
export const contactOf = (messages, extra) =>
  engine.ensureContactMessageIds({ id: 'c', self: '我', target: '对方', messages, ...extra });

export function createTestApp(state = {}) {
  const offload = engine.createAnalysisOffload(engine, { createWorker: null }),
    E = offload.engine,
    views = Object.fromEntries(
      Object.entries(VIEW_FACTORIES)
        .filter(([name]) => /^create\w+View$/.test(name))
        .map(([name, create]) => [name.slice(6), create(React, E)])
    ),
    persistence = {
      cleared: 0,
      flush: async () => {},
      assertStorageSpace: async () => {},
      clear: async () => void persistence.cleared++
    };
  const app = createApp({
    React,
    E,
    offload,
    views,
    persistence,
    mediaUrl: () => 'blob:test',
    parsePdf: async () => []
  });
  app.set({ persistenceReady: true, ...state });
  return app;
}

/**
 * 接管宿主接口。handler(path, body, init) 返回响应数据或 Promise；calls 记录全部请求。
 * 返回对象、{ status, ...数据 } 都可以。
 */
export function mockHost(t, handler) {
  const original = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url, init) => {
    const path = String(url).replace('api/relationship-notes/', ''),
      body = JSON.parse(init.body);
    calls.push({ path, body });
    const { status = 200, ...data } = await handler(path, body, init);
    return Response.json(data, { status });
  };
  t.after(() => (globalThis.fetch = original));
  return calls;
}

/** 手动控制完成时机的 Promise。 */
export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
/** 让已就绪的微任务与立即任务执行完。 */
export const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i++) await new Promise(resolve => setImmediate(resolve));
};
