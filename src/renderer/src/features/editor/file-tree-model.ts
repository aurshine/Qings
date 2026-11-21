import type { FileNode } from '../../global'

export function filterFileTree(nodes: FileNode[], needle: string): FileNode[] {
  return nodes.flatMap((node) => {
    if (!node.isDirectory) {
      const extensionStart = node.name.lastIndexOf('.');
      const allowed = extensionStart > 0 && node.name.slice(extensionStart).toLowerCase() === '.md';
      return allowed && (!needle || node.name.toLocaleLowerCase().includes(needle)) ? [node] : [];
    }
    const children = node.children ? filterFileTree(node.children, needle) : [];
    const matches = !needle || node.name.toLocaleLowerCase().includes(needle) || children.length > 0;
    return matches ? [{ ...node, children: needle && node.name.toLocaleLowerCase().includes(needle) ? node.children : children }] : [];
  });
}
