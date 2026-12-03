const writeTools = new Set(['edit', 'write', 'move'])

export function toolRecovery(tool: string, code: string): string {
  switch (code) {
    case 'MATCH_NOT_FOUND':
      return '用 read 重新读取目标的当前原文，从返回内容中逐字选取 old_text，保留空白和换行后再调用 edit。'
    case 'MATCH_AMBIGUOUS':
      return '用 read 重新读取目标，把匹配位置前后的原文纳入 old_text，使其恰好出现一次；new_text 也要保留不应改动的上下文。'
    case 'NOT_FOUND':
      if (tool === 'move') return '核对 from 是否为已声明的源资源，以及 to 的父目录是否已声明。若缺少目标父目录，改用已有目录，或在获授权后先通过上级目录的 children 声明。'
      if (tool === 'write') return '读取父目录并检查 children。修正 path；如确需创建资源且已获授权，先通过父目录的 children 声明目标，再写入。'
      return '读取已授权的父目录并检查 children，使用其中实际声明的虚拟路径。'
    case 'INVALID_PATH':
      return '从已授权目录的 children 确认虚拟路径。使用以 / 开头的绝对虚拟路径，逐段核对名称、大小写和层级。'
    case 'INVALID_FORMAT':
      if (tool === 'write' || tool === 'edit') return '根据错误定位到输入字段或资源属性。修改目录时，先读取当前 YAML 属性头并核对 children 的 name、kind 和成员范围。'
      if (tool === 'move') return '核对 from、to 及目标父目录类型，并按错误描述修正相关字段后再调用。'
      return '按错误描述修正字段，给出符合工具参数约束的值后再调用。'
    case 'CONFLICT':
      if (tool === 'move') return '重新读取源和目标父目录；若目标已占用，选择尚未占用的 to。若项目状态已变化，先确认当前状态再继续。'
      return '先读取资源当前内容并核对项目状态，再根据最新内容决定是否重新调用。'
    case 'UNSUPPORTED':
      if (tool === 'move') return '核对 from 和 to 是否位于同一分区、互不重叠，且两处都在写入授权范围内。若任务需要额外授权，请说明受限的操作。'
      return '根据错误检查操作限制，只在已授权范围内继续；若任务依赖受限资源，则说明缺少的访问权限。'
    case 'CANCELLED':
      return '等待用户恢复任务。继续前先核对当前资源状态和已有阶段结果。'
    case 'UNKNOWN_AGENT':
      return '从报错列出的可用角色中选择符合任务目标的 agent，再发起委派。'
    default:
      if (writeTools.has(tool)) return '先读取相关资源，核对本次操作是否已经生效，再决定是否重试；若状态无法确认，请说明阻塞。'
      if (tool === 'subagent') return '先核对阶段报告和相关资源状态。可完成的部分继续处理；需要重新委派时，只交给子任务尚未完成的工作。'
      if (tool === 'search') return '按错误描述调整 query、path 或 limit。若仍无法检索，标明未覆盖范围，并尝试读取关键资源。'
      if (tool === 'read') return '核对所请求的资源；暂时无法读取时，保留已取得的结果并说明缺失范围。'
      return '根据错误核对当前状态及调用条件；无法确认恢复方式时，说明具体阻塞。'
  }
}
