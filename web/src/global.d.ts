// Loose ambient types for the Google Cast Sender SDK, loaded dynamically at runtime via a
// <script> tag (see WatchPage.tsx) — no official npm types package for this API.
interface Window {
  cast: any;
}
declare const chrome: any;
