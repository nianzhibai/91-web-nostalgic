import { isMap, isScalar, type Document } from "yaml";

type DraftValue = string | number | boolean;

/**
 * Reads one top-level YAML mapping into a flat draft. Missing or null keys keep
 * their default; `read` may convert a raw value (returning `undefined` falls
 * back to the plain type check against the default).
 */
export function readSectionDraft<Draft extends Record<string, DraftValue>>(
  document: Document,
  section: string,
  defaults: Draft,
  keys: Record<keyof Draft, string>,
  read?: (field: keyof Draft, value: unknown, key: string) => Draft[keyof Draft] | undefined,
): Draft {
  const node = document.get(section, true);
  if (
    node != null &&
    !isMap(node) &&
    !(isScalar(node) && node.value === null)
  ) {
    throw new Error(`${section} 必须是映射对象`);
  }
  const draft = { ...defaults };
  const values = node == null ? undefined : document.toJS()?.[section];
  for (const field of Object.keys(keys) as Array<keyof Draft>) {
    const key = keys[field];
    const valueNode = document.getIn([section, key], true);
    if (valueNode == null || (isScalar(valueNode) && valueNode.value === null)) continue;
    const value = values?.[key];
    const converted = read?.(field, value, key);
    if (converted !== undefined) {
      draft[field] = converted;
    } else if (typeof value !== typeof draft[field]) {
      throw new Error(`${section}.${key} 类型无效`);
    } else {
      draft[field] = value as Draft[keyof Draft];
    }
  }
  return draft;
}
