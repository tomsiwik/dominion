interface Window {
  /** Exposed by electron/preload.ts */
  api: { greet(name: string): Promise<string> }
}
