// Usata sia dallo script dei dati sia dall'app: deve restare identica nei due posti.
export const TEXT_SHARDS = 32;
export function shardOf(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % TEXT_SHARDS;
}
export const shardFile = (i) => `combo-text-${String(i).padStart(2, '0')}.json`;
export const printFile = (i) => `prints-${String(i).padStart(2, '0')}.json`;
