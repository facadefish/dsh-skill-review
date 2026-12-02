/**
 * 接口层的错误类型：只承载「HTTP 状态码 + 稳定错误码 + 一句人话」。
 *
 * 单独成模块，是因为它属于 HTTP 语义，不属于「把清单翻译成页面形状」的视图层。
 * 放在 `views.js` 里再经 `api.js` 转手导出，会让读代码的人以为错误类型是视图的一部分。
 *
 * @module lib/http-errors
 */

export class ApiError extends Error {
  /**
   * @param {number} status HTTP 状态码
   * @param {string} code 稳定错误码（客户端可据此分支，不要匹配 message）
   * @param {string} message 给人看的说明
   */
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
