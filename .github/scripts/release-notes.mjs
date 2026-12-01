import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [tag, target = tag] = process.argv.slice(2);
const versionTag = /^v\d+\.\d+\.\d+$/;
if (!versionTag.test(tag)) throw new Error('Expected a release tag such as v1.2.3.');

const repository = process.env.GITHUB_REPOSITORY || 'VincentZyuApps/LOLModelViewer';
const baseUrl = `https://github.com/${repository}`;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
const commit = git('rev-parse', '--verify', '--end-of-options', `${target}^{commit}`);
const changelog = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const sections = changelog.split(/^## /m).slice(1);
const section = sections.find((part) => {
  const heading = part.split('\n', 1)[0];
  return heading === tag || heading.startsWith(`${tag} `) || heading.startsWith(`[${tag}]`);
});
const summary = section?.slice(section.indexOf('\n') + 1).trim();
const commits = new Set(git('rev-list', '--first-parent', commit).split('\n').slice(1));
const tags = new Map();
for (const candidate of git('tag', '--merged', commit, '--sort=-version:refname').split('\n')) {
  if (!versionTag.test(candidate) || candidate === tag) continue;
  const sha = git('rev-parse', `${candidate}^{commit}`);
  if (commits.has(sha) && !tags.has(sha)) tags.set(sha, candidate);
}
const previous = [...commits].map((sha) => tags.get(sha)).find(Boolean);
const range = previous ? `${previous}..${commit}` : commit;
const log = git('-c', 'log.showSignature=false', 'log', '--reverse', '--topo-order',
  '--format=commit %H%nAuthor: %an <%ae>%nDate:   %aI%n%n%B', range, '--');
const fence = '`'.repeat(Math.max(3, ...Array.from(log.matchAll(/`+/g), ([ticks]) => ticks.length + 1)));
const compare = previous
  ? `[查看完整差异：${previous} → ${tag}](${baseUrl}/compare/${previous}...${tag})`
  : `[浏览 ${tag} 的提交历史](${baseUrl}/commits/${tag}/)`;

process.stdout.write([
  '## 更新摘要',
  summary || '本版本未单独编写更新摘要，请查看下方完整提交记录。',
  compare,
  '## 完整提交记录',
  '<details>\n<summary>展开提交标题、正文与署名</summary>\n\n'
    + `${fence}text\n${log || '此范围没有新增提交。'}\n${fence}\n\n</details>`,
].join('\n\n') + '\n');
