/** Raised when a change is refused. The scene is left exactly as it was. */
export class EngineError extends Error {
  override name = 'EngineError';
}
