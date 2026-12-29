import { compareFileSets, fileText } from "./diff.js";
import { TYPE_LAYOUT, candidatePathsForMember } from "./zipPackage.js";
import { normalizePackageTypes } from "./packageXml.js";

function isPackageXml(path) {
  return String(path || "").toLowerCase() === "package.xml";
}

/** Left = files moving to To, right = the same members as they are in To now. */
export function compareWithTarget(movingFiles = [], targetFiles = []) {
  const rows = compareFileSets(
    movingFiles.filter((f) => !isPackageXml(f.path)),
    targetFiles.filter((f) => !isPackageXml(f.path))
  );
  const counts = { changed: 0, onlyLeft: 0, onlyRight: 0, same: 0 };
  for (const row of rows) counts[row.status] += 1;
  return { rows, counts };
}

export function targetCompareSummary(counts) {
  return "Files: " + [
    `${counts.changed} will change`,
    `${counts.onlyLeft} new in To`,
    `${counts.same} identical`,
    counts.onlyRight ? `${counts.onlyRight} only in To (left alone)` : ""
  ].filter(Boolean).join(" · ");
}

/**
 * The members of the package that To really has, so the backup zip can be deployed again.
 * Child members (fields, record types, …) share their object's file, so look inside it.
 */
export function backupPackageTypes(packageTypes = [], targetFiles = []) {
  const byPath = new Map(targetFiles.map((f) => [f.path, f]));
  const paths = [...byPath.keys()];
  const inOrg = (typeName, member) => {
    if (member === "*") return true;
    const layout = TYPE_LAYOUT[typeName];
    if (!layout) return true;
    if (layout.child || layout.file) {
      const name = layout.child ? member.slice(member.indexOf(".") + 1) : member;
      const file = candidatePathsForMember(typeName, member).map((p) => byPath.get(p)).find(Boolean);
      const text = fileText(file) || "";
      return typeName === "CustomLabels" ? Boolean(file) : text.includes(`<fullName>${name}</fullName>`);
    }
    return candidatePathsForMember(typeName, member)
      .some((p) => (p.endsWith("/") ? paths.some((path) => path.startsWith(p)) : byPath.has(p)));
  };
  return normalizePackageTypes(packageTypes)
    .map((type) => ({ ...type, members: (type.members || []).filter((m) => inOrg(type.name, m)) }))
    .filter((type) => type.members.length);
}

export function sameFiles(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const right = new Map(b.map((f) => [f.path, f.base64]));
  return a.every((f) => right.has(f.path) && right.get(f.path) === f.base64);
}
