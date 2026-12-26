/**
 * No bridge here: each button asks for an address of its own, and the app answers it. "get-update"
 * opens the download page in the browser; "check-update" asks the server again.
 */
export {};

const button = document.querySelector<HTMLButtonElement>("#check")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;

// A check that changes nothing loads this page again, so the person sees that it happened.
const query = new URLSearchParams(window.location.search);
if (query.has("checked")) {
    status.textContent = `Still needed, checked at ${new Date().toLocaleTimeString()}.`;
} else if (query.has("unreached")) {
    status.textContent = "Genos can’t be reached. Check your network and try again.";
}

document.querySelector<HTMLButtonElement>("#get")!.addEventListener("click", () => {
    status.textContent = "The download page opens in your browser.";
    window.location.assign("get-update");
});

button.addEventListener("click", () => {
    button.disabled = true;
    button.textContent = "Checking…";
    window.location.assign("check-update");
});
