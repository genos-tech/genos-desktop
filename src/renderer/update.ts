/** No bridge here: the button asks for "check-update", and the app asks the server again. */
export {};

const button = document.querySelector<HTMLButtonElement>("#check")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;

// A check that changes nothing loads this page again with ?checked, so the person sees it.
if (new URLSearchParams(window.location.search).has("checked")) {
    status.textContent = `Still needed, checked at ${new Date().toLocaleTimeString()}.`;
}

button.addEventListener("click", () => {
    button.disabled = true;
    button.textContent = "Checking…";
    window.location.assign("check-update");
});
