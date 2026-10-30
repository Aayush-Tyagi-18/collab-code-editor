// Puts a file back to how it was before the AI edited it, but only if nobody
// has touched it since (otherwise their work would be wiped). Replaces just the
// part that differs, so other people's cursors in the rest of the file stay put.
export function restoreText(ytext, before, after) {
  const current = ytext.toString();
  if (current !== after) return false;
  let start = 0;
  const max = Math.min(after.length, before.length);
  while (start < max && after[start] === before[start]) start++;
  let endAfter = after.length;
  let endBefore = before.length;
  while (endAfter > start && endBefore > start && after[endAfter - 1] === before[endBefore - 1]) {
    endAfter--;
    endBefore--;
  }
  const apply = () => {
    if (endAfter > start) ytext.delete(start, endAfter - start);
    if (endBefore > start) ytext.insert(start, before.slice(start, endBefore));
  };
  if (ytext.doc) ytext.doc.transact(apply);
  else apply();
  return true;
}
