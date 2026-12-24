/**
 * Whether a picture's address leads the browser to another server, asked of the parser browsers use: capitals, "//host",
 * "/\host", "http:host" and white space inside are all read as they would be. Not another server's: a path of this site,
 * `data:`, `blob:` and our own short names (`sample:`, `ex:`). An address no parser reads counts as another's.
 * The base is neither http nor https, so an address with one of these and no slashes is not taken for a path of it.
 */
export function onAnotherServer(address: string): boolean {
  try {
    const { hostname } = new URL(address, "ftp://own.invalid");
    return hostname !== "" && hostname !== "own.invalid";
  } catch {
    return true;
  }
}
