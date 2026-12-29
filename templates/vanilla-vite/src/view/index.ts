const app = document.querySelector<HTMLElement>("#app")!;
const button = document.createElement("button");
let count = 0;
const show = () => { button.textContent = `Count: ${count}`; };
button.addEventListener("click", () => { count++; show(); });
show();
app.append(button);
