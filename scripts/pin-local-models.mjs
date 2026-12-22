// Pins the local models in `apps/web/src/data/local-models.json` (PROMPT.md section 10.11): the revision of each
// model's repository, the revision of the compiled-library repository, the download size, and an SRI hash of each
// file that is run or read as configuration. Run by a person when a model or the library is changed; it is the
// only place that contacts the model hosts outside the app, and the tests never run it.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../apps/web/src/data/local-models.json', import.meta.url);
const data = JSON.parse(readFileSync(FILE, 'utf8'));

const json = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
};
const sri = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return `sha256-${createHash('sha256')
    .update(Buffer.from(await response.arrayBuffer()))
    .digest('base64')}`;
};

const [{ sha: libRevision }] = await json(
  `https://api.github.com/repos/${data.libraryRepo}/commits?per_page=1`,
);
data.libraryRevision = libRevision;

for (const model of data.models) {
  const info = await json(`https://huggingface.co/api/models/${model.repo}`);
  const tree = await json(`https://huggingface.co/api/models/${model.repo}/tree/${info.sha}`);
  model.revision = info.sha;
  model.downloadMB = Math.round(tree.reduce((sum, file) => sum + (file.size ?? 0), 0) / 1e6);
  const at = (name) => `https://huggingface.co/${model.repo}/resolve/${info.sha}/${name}`;
  const tokenizers = tree.map((file) => file.path).filter((name) => /^tokenizer\.(json|model)$/.test(name));
  model.integrity = {
    config: await sri(at('mlc-chat-config.json')),
    model_lib: await sri(`https://raw.githubusercontent.com/${data.libraryRepo}/${libRevision}/${model.lib}`),
    tokenizer: Object.fromEntries(
      await Promise.all(tokenizers.map(async (name) => [name, await sri(at(name))])),
    ),
  };
  console.log(model.id, model.revision, `${model.downloadMB} MB`);
}
writeFileSync(FILE, `${JSON.stringify(data, null, 2)}\n`);
