/** No bridge here: the button asks for "retry", and the app loads Genos again. */
export {};

const button = document.querySelector<HTMLButtonElement>("#retry")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const query = new URLSearchParams(window.location.search);

const RETRY_EVERY_MS = 30_000;

const retry = () => {
    button.disabled = true;
    button.textContent = "Trying…";
    // The app knows where to go back to.
    window.location.assign("retry");
};

// The server answered with an error of its own: the network is not what to check.
const serverDown = query.has("server");
if (serverDown) {
    document.querySelector("#why")!.textContent =
        "Genos is having trouble. This page tries again by itself.";
}

// A failed try loads this page again with ?tried, so the person sees that it happened.
if (query.has("tried")) {
    const still = serverDown ? "Still not back" : "Still no connection";
    status.textContent = `${still} at ${new Date().toLocaleTimeString()}.`;
}

button.addEventListener("click", retry);
window.addEventListener("online", retry);
window.setTimeout(retry, RETRY_EVERY_MS);
