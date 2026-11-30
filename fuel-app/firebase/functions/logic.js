/** Pure helpers for the push function (tested without Firebase). */

/** Items added between two versions of a ping document (by time + sender). */
function newItems(before, after) {
  var seen = {};
  (before || []).forEach(function (it) { seen[it.at + "_" + it.byUid] = 1; });
  return (after || []).filter(function (it) { return it && !seen[it.at + "_" + it.byUid]; });
}

/** Who reads a ping document: "uid" = that person; "_all", "_staff", "_office", "_managers", "_admin" = groups (as in the app). */
function recipients(id, users) {
  if (id.charAt(0) !== "_") return [id];
  return (users || []).filter(function (u) {
    if (u.active === false || u.pending) return false;
    var r = u.role || "driver";
    if (id === "_all") return true;
    if (id === "_staff") return r === "driver";
    if (id === "_office") return r === "supervisor" || r === "manager" || r === "admin";
    if (id === "_managers") return r === "manager" || r === "admin";
    if (id === "_admin") return r === "admin";
    return false;
  }).map(function (u) { return u.uid; });
}

module.exports = { newItems: newItems, recipients: recipients };
