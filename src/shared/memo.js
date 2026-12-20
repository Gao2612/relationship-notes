// 文本判定和时间解析是纯函数，一段聊天里同一句话（“哈哈哈”“嗯”“晚安”）和同一个时间戳会被
// 每日时间线、互动指标、分期评分、关系阶段反复判定。按字符串缓存结果，避免重复跑正则。
//
// - 只缓存字符串参数；其他类型照常直接计算。
// - 结果必须是原始值或不会被修改的对象（调用方不得改写返回值）。
// - 条目数有上限，满了整体清空，内存不会随聊天量无限增长。

export function memoText(fn, limit = 50000) {
  let cache = new Map();
  const memo = text => {
    if (typeof text !== 'string') return fn(text);
    const hit = cache.get(text);
    if (hit !== undefined || cache.has(text)) return hit;
    const value = fn(text);
    if (cache.size >= limit) cache = new Map();
    cache.set(text, value);
    return value;
  };
  return memo;
}
