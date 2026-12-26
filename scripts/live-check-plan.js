import { ADAPTERS } from '../src/adapters/index.js';

export function targetsFor({ only, allModels }) {
  const everyTarget = ADAPTERS.flatMap((adapter) => {
    const modelIds = adapter.fields.find((field) => field.key === 'model').options;
    return modelIds.map((modelId, index) => ({ adapter, platformId: adapter.platformId, modelId, isFirstModel: index === 0 }));
  });
  const engineWanted = (target) => only.length === 0 || only.includes(target.adapter.id);
  return everyTarget.filter((target) => only.includes(target.modelId) || (engineWanted(target) && (allModels || target.isFirstModel)));
}

export function readArguments(flags) {
  const valueOf = (name) => flags.find((flag) => flag.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  return {
    rehearse: flags.includes('--rehearse'),
    keyInBrowser: flags.includes('--key-in-browser'),
    allModels: flags.includes('--all-models'),
    withTools: flags.includes('--tools'),
    withServer: flags.includes('--mcp'),
    only: valueOf('--only').split(',').filter(Boolean),
  };
}
