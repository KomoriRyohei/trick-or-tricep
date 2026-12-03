/**
 * The end-to-end script takes the real ghost on the server it runs against. So it runs only against this machine,
 * unless the caller says `--allow-remote`. This is the check: the host must be exactly `localhost` or `127.0.0.1`.
 */
export function isLocalBase(base: string): boolean {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return false;
  }
  return (url.protocol === "http:" || url.protocol === "https:") && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}
