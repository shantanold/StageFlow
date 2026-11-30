/** Loose street-address key for matching spreadsheet rows to jobs. */
export function normAddr(a: string): string {
  return a
    .toLowerCase()
    .replace(/\n/g, " ")
    .replace(/\bdrive\b/g, "dr")
    .replace(/\blane\b/g, "ln")
    .replace(/\bcourt\b/g, "ct")
    .replace(/\bcircle\b/g, "cir")
    .replace(/\bstreet\b/g, "st")
    .replace(/\bavenue\b/g, "ave")
    .replace(/\broad\b/g, "rd")
    .replace(/\bboulevard\b/g, "blvd")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function streetKey(a: string): string {
  let s = normAddr(a);
  for (const tok of [
    "tx", "texas", "houston", "sugar land", "sugarland", "katy", "richmond",
    "missouri city", "missoure city", "pearland", "cypress", "conroe",
    "league city", "united states",
  ]) {
    s = s.replace(new RegExp(`\\b${tok}\\b`, "g"), " ");
  }
  s = s.replace(/\b\d{5}(?:\d{4})?\b/g, " ").replace(/\s+/g, " ").trim();
  return s.split(" ").slice(0, 4).join(" ");
}
