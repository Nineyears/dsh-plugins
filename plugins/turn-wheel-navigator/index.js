/**
 * Host half of the wheel-driven turn navigator.
 *
 * The capability lives entirely in the browser half: it listens for wheel
 * gestures over the shipped turn rail and clicks the neighbouring mark, so the
 * transcript, history paging and hover previews all stay owned by the shipped
 * Chat view. Nothing is registered on the Host.
 */
export function apply() {}
