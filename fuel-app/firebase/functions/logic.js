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
/** 8.6.2 owners = [main owner uid, …second owners] (or one uid string, as before). */
function ownerList(o) { return (Array.isArray(o) ? o : [o]).filter(Boolean); }

function canSetPassword(callerUid, caller, targetUid, target, ownerUid) {
  const owners = ownerList(ownerUid), isOwn = owners.indexOf(callerUid) >= 0;
  if (!caller || caller.role !== "admin" || caller.active === false || caller.pending) return "Only admins can set passwords.";
  if (!target) return "That person was not found.";
  if (callerUid === targetUid) return "Use Profile → Change password for your own.";
  if (owners.length && targetUid === owners[0]) return "Only the owner can change the owner's password.";
  if (owners.length && owners.indexOf(targetUid) >= 0 && callerUid !== owners[0]) return "Only the owner can change an owner's password.";
  if (owners.length && target.role === "admin" && !isOwn) return "Only the owner can set an admin's password.";
  return "";
}

/**
 * 7.16.23 May this person delete someone's whole account (sign-in email included)? The owner only (before an owner is set:
 * any allowed admin); never yourself and never the owner. The person's profile may already be gone (an old app-only delete):
 * then the sign-in is still removed.
 */
function canDeleteAccount(callerUid, caller, targetUid, target, ownerUid) {
  if (!caller || caller.role !== "admin" || caller.active === false || caller.pending) return "Only the owner can delete accounts.";
  const owners = ownerList(ownerUid);
  if (owners.length && owners.indexOf(callerUid) < 0) return "Only the owner can delete accounts.";
  if (!targetUid) return "That person was not found.";
  if (callerUid === targetUid) return "You can't delete your own account here.";
  if (owners.indexOf(targetUid) >= 0) return "The owner's account can't be deleted.";
  return "";
}

module.exports = { newItems: newItems, recipients: recipients, canSetPassword: canSetPassword, canDeleteAccount: canDeleteAccount };
