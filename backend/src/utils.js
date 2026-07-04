import yaml from 'js-yaml';

export function toYaml(obj) {
  return yaml.dump(obj, { lineWidth: 120, noRefs: true });
}

export function fromYaml(str) {
  return yaml.load(str);
}

// Walk a catalog entry and resolve {{ variable }} markers against a values map.
// Unresolved markers are left as-is so the aggregation step can handle them.
export function resolveTemplateVars(obj, vars) {
  if (typeof obj === 'string') {
    return obj.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? `{{ ${k} }}`);
  }
  if (Array.isArray(obj)) return obj.map(item => resolveTemplateVars(item, vars));
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj).map(([k, v]) => [k, resolveTemplateVars(v, vars)])
    );
  }
  return obj;
}
