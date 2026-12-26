// 沟通、时间线、资料整理与媒体路由共用的字段校验。
import { HttpError, isPlainObject } from './http.js';

export const LLM_FAILURE = { fallback: '模型服务暂时不可用，请检查 DSH 中的提供商设置后重试。' };
export const GENERATION_STOPPED = { cancelled: '已取消生成。', timeout: '模型响应超时，请稍后重试。' };

export function record(value, keys, optional = []) {
  if (
    !isPlainObject(value) ||
    Object.keys(value).some(key => !keys.includes(key)) ||
    keys.some(key => !optional.includes(key) && !(key in value))
  )
    throw new HttpError('请求字段不完整或包含未知字段。');
}
export function text(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    throw new HttpError('请求文字为空或超过长度限制。');
}
const integerIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

/** 每日统计的日期、条数与分值范围；countKeys 为该接口使用的条数字段。 */
export function validateDayStats(day, countKeys, activityMessage) {
  text(day.date, 10, true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date)) throw new HttpError('日历日期无效。');
  if (countKeys.some(key => !integerIn(day[key], 0, 1e4))) throw new HttpError('日历统计无效。');
  if (!integerIn(day.activityScore, 0, 100)) throw new HttpError(activityMessage);
  if (day.affinityScore !== null && !integerIn(day.affinityScore, 0, 100)) throw new HttpError('关系指数无效。');
  if (day.affinityChange !== null && !integerIn(day.affinityChange, -100, 100))
    throw new HttpError('关系指数变化值无效。');
}
