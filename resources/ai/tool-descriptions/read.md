读取已知路径的资源原文，支持在 `requests` 中批量读取多个目标（路径未知时先用 `search`）。

- 目录返回完整内容与成员声明，忽略 `offset`/`limit`。路径末尾的单个 `/` 要求目标为目录，例如读取 `/fiction/` 时回执路径为 `/fiction`。
- 文件支持按正文行分页（`offset`、`limit`）；需要完整内容时继续翻页直至 `reached_end` 为真。

按请求顺序返回 `<resource>` 或 `<error>`，单项失败不影响其余结果；`<diagnostic>` 表示格式存在问题，但原文仍可读取。
