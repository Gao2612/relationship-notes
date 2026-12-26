// react-dom 在加载时检查 window，决定输入框的 change 事件怎么监听；必须先于 react-dom 导入本模块。
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html>');
globalThis.window = window;
globalThis.document = window.document;
