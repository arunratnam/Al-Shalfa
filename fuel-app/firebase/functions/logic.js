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

/**
 * May this person set a new password for someone else? Admins and above (admin role, so admin / CEO / owner), allowed and active;
 * never for themselves (they use "Forgot password?"); another admin's password only by the owner (when an owner is set).
 */
function canSetPassword(callerUid, caller, targetUid, target, ownerUid) {
  if (!caller || caller.role !== "admin" || caller.active === false || caller.pending) return "Only admins can set passwords.";
  if (!target) return "That person was not found.";
  if (callerUid === targetUid) return "Use Profile → Change password for your own.";
  if (ownerUid && targetUid === ownerUid) return "Only the owner can change the owner's password.";
  if (ownerUid && target.role === "admin" && callerUid !== ownerUid) return "Only the owner can set an admin's password.";
  return "";
}

/** Only the owner changes someone's sign-in email (staff give it when they register and can't change it themselves). */
function canSetEmail(callerUid, caller, targetUid, target, ownerUid, email) {
  if (!ownerUid || callerUid !== ownerUid || !caller || caller.active === false) return "Only the owner can change sign-in emails.";
  if (!target) return "That person was not found.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ""))) return "That email address doesn't look right.";
  return "";
}

module.exports = { newItems: newItems, recipients: recipients, canSetPassword: canSetPassword, canSetEmail: canSetEmail };
