/** No bridge here: the button goes back to Genos, which the app allows like any Genos address. */
export {};

const button = document.querySelector<HTMLButtonElement>("#retry")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const query = new URLSearchParams(window.location.search);

const RETRY_EVERY_MS = 30_000;

const retry = () => {
    const to = query.get("to");
    if (!to) return;
    button.disabled = true;
    button.textContent = "Trying…";
    window.location.assign(to);
};

// A failed try loads this page again with ?tried, so the person sees that it happened.
if (query.has("tried")) {
    status.textContent = `Still no connection at ${new Date().toLocaleTimeString()}.`;
}

button.addEventListener("click", retry);
window.addEventListener("online", retry);
window.setTimeout(retry, RETRY_EVERY_MS);
