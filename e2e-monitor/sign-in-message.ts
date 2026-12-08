// Turns the sign-in message a test student sees into a plain-words reason for the monitor report.
// Pure text logic (no browser), so a unit test can pin it: tests/monitor-sign-in-message.test.cjs.
//
// "Choose an active class and sign in again." comes from the server when the name and passcode were
// ACCEPTED but it could not find an active class for the student. For the monitor's fictional test
// student that means the account has no class any more (taken out of "Testing", or the class was
// switched off or deleted). It is a data problem on the test account, not a broken student sign-in.

export const NO_ACTIVE_CLASS = /Choose an active class and sign in again/i;
export const NOT_ACTIVE_IN_CLASS = /not active in the selected class/i;
export const BAD_NAME_OR_PASSCODE = /Check your name and passcode/i;

/** A plain-words explanation for a known sign-in message, or null when the message is not one we know. */
export function explainSignInMessage(message: string): string | null {
  const text = String(message || '');
  if (NO_ACTIVE_CLASS.test(text) || NOT_ACTIVE_IN_CLASS.test(text)) {
    return 'The test student signed in with the right name and passcode, but has NO ACTIVE CLASS: the site said "' + text.trim() +
      '". Real students are not affected by this. Fix: Owner Admin > Schools > (the school with the Testing class) > Classes > Testing > Students > choose "Monitor Testbot" > Add to class, and make sure the Testing class is active. See docs/SITE-MONITOR.md.';
  }
  if (BAD_NAME_OR_PASSCODE.test(text)) {
    return 'The site did not accept the test student\'s name or passcode ("' + text.trim() +
      '"). Check that the GitHub secrets FTT_TEST_STUDENT_NAME and FTT_TEST_STUDENT_PASSCODE match the account, and that the passcode was not changed. See docs/SITE-MONITOR.md.';
  }
  return null;
}
