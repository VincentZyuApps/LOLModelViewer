import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

// 让 Node 测试运行器也能 import .yaml（Vite 侧由 @modyfi/vite-plugin-yaml 处理）。
export async function load(url, context, nextLoad) {
  if (url.endsWith('.yaml') || url.endsWith('.yml')) {
    const data = yaml.load(await readFile(fileURLToPath(url), 'utf8')) ?? {};
    return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(data)};` };
  }
  return nextLoad(url, context);
}
