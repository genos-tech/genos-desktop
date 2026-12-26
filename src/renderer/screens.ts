/** A click on a picture shares that screen. Cancel has the focus, so Enter shares nothing. */
export {};

const list = document.querySelector<HTMLDivElement>("#screens")!;
const answer = (screen: number | null) => window.genosLocal.answerScreen(screen);

document.querySelector("#cancel")!.addEventListener("click", () => answer(null));
window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") answer(null);
});

void window.genosLocal.screenPictures().then((pictures) => {
    pictures.forEach((picture, index) => {
        const button = document.createElement("button");
        button.type = "button";
        const image = document.createElement("img");
        image.src = picture;
        image.alt = "";
        button.append(image, `Screen ${index + 1}`);
        button.addEventListener("click", () => answer(index));
        // Enter never shares, not even with the focus on a picture: Space does.
        button.addEventListener("keydown", (event) => {
            if (event.key === "Enter") event.preventDefault();
        });
        list.append(button);
    });
});
