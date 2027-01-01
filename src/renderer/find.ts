/** The find bar: what is typed is looked for in the Genos page under it. */
import type { FindCount, PageTheme } from "../shared/protocol.js";

const input = document.querySelector<HTMLInputElement>("#text")!;
const count = document.querySelector<HTMLSpanElement>("#count")!;
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!;

const wear = (theme: PageTheme | null) => {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
};

const showCount = (found: FindCount | null) => {
    count.classList.toggle("bad", found?.total === 0);
    count.textContent = !found
        ? ""
        : found.total
          ? `${found.current} of ${found.total}`
          : "No results";
};

const search = () => window.genosLocal.find(input.value);

input.addEventListener("input", search);
window.addEventListener("keydown", (event) => {
    // The Enter or Escape that ends a Japanese word belongs to the word.
    if (event.isComposing) return;
    if (event.key === "Escape") window.genosLocal.findClose();
    else if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        window.genosLocal.findStep(!event.shiftKey);
    }
});
button("previous").addEventListener("click", () => window.genosLocal.findStep(false));
button("next").addEventListener("click", () => window.genosLocal.findStep(true));
button("close").addEventListener("click", () => window.genosLocal.findClose());

window.genosLocal.onFindCount(showCount);
window.genosLocal.onFindTheme(wear);
window.genosLocal.onFindShown((theme) => {
    wear(theme);
    input.focus();
    input.select();
    // A bar that is already searching keeps its place.
    if (input.value && !count.textContent) search();
});
