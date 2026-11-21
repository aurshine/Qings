export interface GithubRepository {
  owner: string
  name: string
  slug: string
  url: string
}

/** package.json.repository.url is the single configured repository address. */
export function parseGithubRepository(address: string): GithubRepository | null {
  const url = new URL(address)
  const match = url.pathname.replace(/\/$/, '').match(/^\/([a-z0-9-]+)\/([a-z0-9_.-]+?)(?:\.git)?$/i)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password
    || url.search || url.hash || !match || match[2] === '.' || match[2] === '..') {
    throw new Error('请在 package.json.repository.url 填写 https://github.com/所有者/仓库名')
  }
  const [, owner, name] = match
  if (owner.toUpperCase() === 'OWNER' && name.toUpperCase() === 'REPOSITORY') return null
  return { owner, name, slug: `${owner}/${name}`, url: `https://github.com/${owner}/${name}` }
}
