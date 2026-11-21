读取一个或多个目标资源，单个目标也须使用 `requests` 数组，例如 `{"requests":[{"path":"/"}]}`。目录返回完整内容；文件返回完整属性头（如有）与按行分页的正文（属性头不占正文行号）。

`<qings_read>` 按请求顺序返回 `<resource>` 或 `<error>`，单项失败不影响其余结果。文件结果上的 `offset`、`limit`、`total` 和 `reached_end` 描述正文分页，`<diagnostic>` 提示格式解析问题。找不到目标时请按错误信息核对路径。
