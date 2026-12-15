// The demo bundles Marquee's server code into the browser. The Node modules
// it imports serve only the real fetches, which the demo replaces, so each
// resolves to this stand-in. Anything that calls one throws.
const missing = () => {
  throw new Error("Not available in the demo");
};

export default new Proxy({}, { get: () => missing });
export const createHash = missing;
export const randomBytes = missing;
export const readFile = missing;
