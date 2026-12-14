/*
 * Plain help for a sign-in that cannot reach Google's sign-in service.
 *
 * A boy's passcode is checked by our own function (us-central1-b3-games.cloudfunctions.net).
 * After that the browser must swap the custom token for a Firebase login at
 * identitytoolkit.googleapis.com (accounts:signInWithCustomToken, then accounts:lookup), and
 * keep it fresh at securetoken.googleapis.com. When a school or home internet filter blocks
 * those two addresses, Firebase only says "auth/network-request-failed".
 * Teacher Google sign-in additionally needs auth.sols.tools, accounts.google.com and apis.google.com.
 *
 * The messages name the exact addresses, because "allow *.googleapis.com" is not always enough
 * for a filter (some match wildcards only for web pages, or block sign-in services separately).
 */
(function (root) {
  "use strict";
  var STUDENT_HOSTS = ["identitytoolkit.googleapis.com", "securetoken.googleapis.com"];
  var TEACHER_HOSTS = ["auth.sols.tools", "accounts.google.com", "apis.google.com"].concat(STUDENT_HOSTS);

  function isNetworkBlock(error) {
    if (!error) return false;
    if (error.code === "auth/network-request-failed") return true;
    return /network-request-failed|network AuthError/i.test(String(error.message || ""));
  }

  // Teacher Google sign-in: when the filter blocks apis.google.com (Google's sign-in helper script),
  // Firebase reports "auth/internal-error" instead of a network error (seen on staging 2026-12-14).
  function isTeacherSignInBlocked(error) {
    if (isNetworkBlock(error)) return true;
    if (!error) return false;
    return error.code === "auth/internal-error" || /\(auth\/internal-error\)/.test(String(error.message || ""));
  }

  function studentMessage() {
    return "Your passcode is right, but this computer cannot reach Google sign-in. Reload and try again. " +
      "If it still fails, ask your internet filter to allow " + STUDENT_HOSTS.join(" and ") +
      ", or use a different internet connection.";
  }

  function teacherMessage() {
    return "Google sign-in could not reach Google from this computer. Reload the page and try once more. " +
      "If it fails again, your internet filter is blocking it: ask the filter to allow " +
      TEACHER_HOSTS.slice(0, -1).join(", ") + " and " + TEACHER_HOSTS[TEACHER_HOSTS.length - 1] +
      ", or use a different internet connection.";
  }

  var api = Object.freeze({
    STUDENT_HOSTS: STUDENT_HOSTS.slice(),
    TEACHER_HOSTS: TEACHER_HOSTS.slice(),
    isNetworkBlock: isNetworkBlock,
    isTeacherSignInBlocked: isTeacherSignInBlocked,
    studentMessage: studentMessage,
    teacherMessage: teacherMessage
  });
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FTTSignInNetworkHelp = api;
})(typeof window !== "undefined" ? window : globalThis);
