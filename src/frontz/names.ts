/**
 * Cuts a line at the names in it, so those can be made into something to point
 * at. Every other piece is a name: "A broke B" gives "", "A", " broke ", "B", "".
 * ponytail: goes by the words alone, so a gang called "truce" lights up in any
 * line about one. Have notes carry their gangs if that ever bothers anyone.
 */
export function cutAtNames(text: string, names: string[]): string[] {
  const found = names
    .filter((n) => n !== "" && text.includes(n))
    // "Old Town Boys" before "Old Town".
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  if (found.length === 0) return [text];
  return text.split(
    new RegExp(
      `(?<![\\p{L}\\p{N}])(${found.join("|")})(?![\\p{L}\\p{N}])`,
      "u",
    ),
  );
}
