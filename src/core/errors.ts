/** An expected problem. Its message is shown to the user as-is, so never put internals in it. */
export class UserFacingError extends Error {
  override name = "UserFacingError";
}
