const time = document.querySelector<HTMLElement>("#time")!;
const show = () => { time.textContent = new Date().toLocaleTimeString(); };
show();
setInterval(show, 1000);
